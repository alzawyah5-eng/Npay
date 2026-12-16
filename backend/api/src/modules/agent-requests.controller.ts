import {
  Controller,
  Get,
  Post,
  Req,
  Param,
  Inject,
  HttpCode,
  HttpException,
} from "@nestjs/common";
import type { Request } from "express";
import type { Pool } from "pg";
import type { PoolClient } from "pg";
import { createHmac, createDecipheriv } from "node:crypto";
import { authenticatedAccount } from "./accounts.controller.js";
import { onboardingKey, seal } from "../../../database/onboarding.mjs";
import { localUnverifiedPhoneTransferAllowed } from "./phone-policy.js";
import {lockRate,simulatedAedServiceFeeMinor} from "./agent-exchange-rates.js";

const simulationStages = ['QUOTED','CONSENT_SIMULATED','PAYMENT_SIMULATED','SIMULATION_COMPLETE'];
const simulationFields = `id AS reference, route, revision, customer_id AS customer, beneficiary_id AS recipient,
  send_minor::text AS "sendMinor", fee_minor::text AS "feeMinor",(send_minor+fee_minor)::text AS "totalMinor",
  receive_minor::text AS "receiveMinor",left(route,3) AS currency,trim_scale(rate)::text AS rate,
  expires_at AS "expiresAt", expires_at<=clock_timestamp() AS expired,stage`;
function simulationResult(snapshot:Record<string,unknown>, row:Record<string,unknown>) {
  const stage=simulationStages.indexOf(String(row.stage));
  return {...snapshot,quote:{...row,synthetic:true,hasConsent:stage>=1,paymentVerified:stage>=2,
    transferId:stage===3?row.reference:null,transferStatus:row.stage}};
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function ref(x: unknown): string {
  if (typeof x !== "string" || !uuid.test(x))
    throw new HttpException("Invalid Npay reference.", 400);
  return x;
}
function amount(x: unknown): string {
  if (typeof x !== "string" || !/^[1-9]\d{0,11}$/.test(x))
    throw new HttpException(
      "Enter a positive AED amount within the supported limit.",
      400,
    );
  return x;
}

@Controller("v1/mobile/agent-requests")
export class AgentRequestsController {
  constructor(@Inject("NPAY_ACCOUNT_POOL") private readonly db: Pool) {
    localUnverifiedPhoneTransferAllowed();
  }
  private async withPhonePolicy<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT set_config('npay.nonprod_phone_transfer_bypass',$1,true)",
        [localUnverifiedPhoneTransferAllowed() ? "true" : "false"],
      );
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  @Post("quote-review")
  @HttpCode(200)
  async quote(@Req() req: Request) {
    const actor = await authenticatedAccount(this.db, req, "agent"),
      b = req.body ?? {};
    const r = await this.withPhonePolicy(async (client) => {
      const { rows: [row] } = await client.query(
        "SELECT npay_private.mobile_wallet_quote($1,$2,$3,$4) AS item",
        [actor.id, ref(b.customerId), ref(b.beneficiaryId), amount(b.amountMinor)],
      );
      return row;
    });
    if (!r.item)
      throw new HttpException("Selected recipient unavailable.", 404);
    return r.item;
  }
  @Post("wallet-quotes") @HttpCode(200)
  async issue(@Req() req:Request) {
    const actor=await authenticatedAccount(this.db,req,"agent");
    const id=ref(req.get("Idempotency-Key")), b=req.body??{};
    const customer=ref(b.customerId), recipient=ref(b.beneficiaryId), minor=amount(b.amountMinor);
    return this.withPhonePolicy(async db=>{
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id]);
      const {rows:[{item}]}=await db.query('SELECT npay_private.mobile_wallet_quote($1,$2,$3,$4) AS item',[actor.id,customer,recipient,minor]);
      if(!item || !item.customerEligible || item.restricted || item.revision!==b.revision)
        throw new HttpException('Refresh the customer and beneficiary. Their current eligibility is required for a quote.',409);
      const read=async()=>(await db.query(`SELECT ${simulationFields} FROM npay_app.synthetic_wallet_quotes WHERE account_id=$1 AND id=$2`,[actor.id,id])).rows[0];
      const existing=await read();
      if(existing){
        if(existing.customer!==customer||existing.recipient!==recipient||existing.sendMinor!==minor||existing.revision!==b.revision)
          throw new HttpException('That request reference belongs to another quote.',409);
        return simulationResult(item,existing);
      }
      if(item.quote && !item.quote.expired)return item;
      const currency=item.route==='PHP_GCASH'?'PHP':item.route==='BDT_BKASH'?'BDT':null;
      if(!currency)throw new HttpException('Unsupported wallet route.',400);
      await db.query("SELECT set_config('npay.finxplor_actor',$1,true)",[actor.id]);
      await lockRate(db,currency,true,'AED');
      const result=await db.query(`WITH latest AS (
        SELECT * FROM npay_app.agent_exchange_rates WHERE base_currency='AED' AND currency=$7 ORDER BY revision DESC LIMIT 1)
        INSERT INTO npay_app.synthetic_wallet_quotes(id,account_id,customer_id,beneficiary_id,revision,route,send_minor,fee_minor,receive_minor,rate_id,rate,expires_at)
        SELECT $1,$2,$3,$4,$5,$6,$8::bigint,$9,round(rate*$8::bigint),id,rate,least(expires_at,clock_timestamp()+interval '5 minutes')
        FROM latest WHERE source='MANUAL' AND expires_at>clock_timestamp() AND round(rate*$8::bigint)>0`,
        [id,actor.id,customer,recipient,b.revision,item.route,currency,minor,simulatedAedServiceFeeMinor]);
      if(!result.rowCount)throw new HttpException('A current published AED rate producing a positive receiving amount is required.',409);
      return simulationResult(item,await read());
    });
  }

  @Post("wallet-quotes/:id/steps") @HttpCode(200)
  async simulate(@Req() req:Request,@Param('id') reference:string) {
    const actor=await authenticatedAccount(this.db,req,"agent"), id=ref(reference);
    const stage=simulationStages.indexOf(req.body?.stage);
    if(stage<1)throw new HttpException('Unknown simulation step.',400);
    return this.withPhonePolicy(async db=>{
      const {rows:[row]}=await db.query(`SELECT ${simulationFields} FROM npay_app.synthetic_wallet_quotes WHERE id=$1 AND account_id=$2 FOR UPDATE`,[id,actor.id]);
      if(!row)throw new HttpException('Synthetic quote unavailable.',404);
      const {rows:[{item}]}=await db.query('SELECT npay_private.mobile_wallet_quote($1,$2,$3,$4) AS item',[actor.id,row.customer,row.recipient,row.sendMinor]);
      if(!item||item.restricted||!item.customerEligible||item.revision!==row.revision)
        throw new HttpException('Customer or beneficiary eligibility changed. Request a new quote.',409);
      const current=simulationStages.indexOf(row.stage);
      if(current<stage){
        if(stage!==current+1)throw new HttpException('Complete the previous simulation step first.',409);
        const updated=await db.query('UPDATE npay_app.synthetic_wallet_quotes SET stage=$2 WHERE id=$1 AND expires_at>clock_timestamp()',[id,simulationStages[stage]]);
        if(!updated.rowCount)throw new HttpException('Synthetic quote expired. Request a new quote.',409);
        row.stage=simulationStages[stage];
      }
      return simulationResult(item,row);
    });
  }
  @Get("drafts")
  async drafts(@Req() req: Request) {
    const actor = await authenticatedAccount(this.db, req, "agent");
    const result = await this.db.query(
      `SELECT id,customer_id AS "customerId",beneficiary_id AS "beneficiaryId",beneficiary_version AS revision,
      route,amount_minor::text AS "amountMinor",created_at AS "createdAt" FROM npay_app.mobile_wallet_drafts WHERE account_id=$1 ORDER BY created_at DESC,id DESC LIMIT 50`,
      [actor.id],
    );
    return { items: result.rows };
  }
  @Post("drafts")
  @HttpCode(200)
  async saveDraft(@Req() req: Request) {
    const actor = await authenticatedAccount(this.db, req, "agent"),
      b = req.body ?? {};
    const key = ref(req.get("Idempotency-Key")),
      customer = ref(b.customerId),
      beneficiary = ref(b.beneficiaryId),
      minor = amount(b.amountMinor);
    if (
      !Number.isSafeInteger(b.revision) ||
      b.revision < 1 ||
      b.revision > 2147483647
    )
      throw new HttpException("Refresh the recipient revision.", 400);
    const result = await this.withPhonePolicy((client) => client.query(
      `WITH snapshot AS (SELECT npay_private.mobile_wallet_quote($1,$2,$3,$4) AS v)
      INSERT INTO npay_app.mobile_wallet_drafts AS d(id,account_id,customer_id,beneficiary_id,amount_minor,beneficiary_version,route)
      SELECT $5,$1,$2,$3,$4,$6,v->>'route' FROM snapshot WHERE v->>'customerEligible'='true' AND v->>'restricted'='false' AND (v->>'revision')::integer=$6
      ON CONFLICT(id) DO UPDATE SET id=d.id WHERE (d.account_id,d.customer_id,d.beneficiary_id,d.amount_minor,d.beneficiary_version)=
      (excluded.account_id,excluded.customer_id,excluded.beneficiary_id,excluded.amount_minor,excluded.beneficiary_version)
      RETURNING id`,
      [actor.id, customer, beneficiary, minor, key, b.revision],
    ));
    if (!result.rowCount)
      throw new HttpException(
        "Check customer eligibility, account access and the current recipient revision before saving.",
        409,
      );
    return { id: key, status: "DRAFT" };
  }
  @Post("support")
  @HttpCode(200)
  async support(@Req() req: Request) {
    const actor = await authenticatedAccount(this.db, req, "agent"),
      b = req.body ?? {},
      id = ref(req.get("Idempotency-Key"));
    const reference = b.reference == null ? null : ref(b.reference);
    if (
      !["account", "transfer", "wallet", "identity"].includes(b.category) ||
      typeof b.description !== "string" ||
      b.description.trim().length < 5 ||
      b.description.length > 500
    )
      throw new HttpException(
        "Choose an issue category and enter a short description.",
        400,
      );
    const key = await onboardingKey(this.db),
      message = b.description.trim();
    const digest = createHmac("sha256", key)
      .update(JSON.stringify([actor.id, id, b.category, reference, message]))
      .digest();
    const result = await this.db.query(
      `INSERT INTO npay_app.mobile_support_requests AS s(id,account_id,category,reference,description_ciphertext,payload_digest)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET id=s.id WHERE s.account_id=excluded.account_id AND s.payload_digest=excluded.payload_digest RETURNING id`,
      [
        id,
        actor.id,
        b.category,
        reference,
        seal(key, Buffer.from(message), actor.id + "/" + id + "/support"),
        digest,
      ],
    );
    if (!result.rowCount)
      throw new HttpException("That request reference was already used.", 409);
    return { id, status: "RECEIVED" };
  }
}

@Controller("v1/admin/wallet-transfer-drafts")
export class AdminWalletTransferDraftsController {
  constructor(@Inject("NPAY_ACCOUNT_POOL") private readonly db: Pool) {}

  @Get()
  async list(@Req() req: Request) {
    const admin = await authenticatedAccount(this.db, req, "admin");
    const {rows} = await this.db.query(
      `SELECT d.id, a.agent_code AS agent, d.route, d.amount_minor::text AS "amountMinor",
              d.created_at AS "createdAt"
         ,d.status FROM (
           SELECT id,account_id,route,amount_minor,created_at,'DRAFT' AS status FROM npay_app.mobile_wallet_drafts
           UNION ALL SELECT id,account_id,route,send_minor,created_at,
           'Synthetic · ' || CASE WHEN stage<>'SIMULATION_COMPLETE' AND expires_at<=now() THEN 'EXPIRED' ELSE stage END
           FROM npay_app.synthetic_wallet_quotes
         ) d
         JOIN npay_private.dashboard_wallet_draft_agents($1) a ON a.account_id=d.account_id
        ORDER BY d.created_at DESC,d.id DESC LIMIT 100`, [admin.id]);
    return {items: rows};
  }
}

@Controller("v1/admin/agent-support")
export class AdminAgentSupportController {
  constructor(@Inject("NPAY_ACCOUNT_POOL") private readonly db: Pool) {}
  @Get()
  async inbox(@Req() req: Request) {
    await authenticatedAccount(this.db, req, "admin");
    return {
      items: (
        await this.db
          .query(`SELECT s.id,a.name AS agent,s.category,s.reference,s.created_at AS "createdAt"
      FROM npay_app.mobile_support_requests s JOIN npay_app.accounts a ON a.id=s.account_id AND a.role='agent'
      ORDER BY s.created_at DESC,s.id DESC LIMIT 100`)
      ).rows,
    };
  }
  @Get(":id")
  async detail(@Req() req: Request, @Param("id") id: string) {
    await authenticatedAccount(this.db, req, "admin");
    const {
      rows: [r],
    } = await this.db.query(
      "SELECT account_id,description_ciphertext FROM npay_app.mobile_support_requests WHERE id=$1",
      [ref(id)],
    );
    if (!r) throw new HttpException("Request unavailable.", 404);
    const bytes: Buffer = r.description_ciphertext,
      key = await onboardingKey(this.db);
    const aes = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    aes.setAAD(Buffer.from(r.account_id + "/" + id + "/support"));
    aes.setAuthTag(bytes.subarray(12, 28));
    return {
      id,
      description: Buffer.concat([
        aes.update(bytes.subarray(28)),
        aes.final(),
      ]).toString("utf8"),
    };
  }
}
