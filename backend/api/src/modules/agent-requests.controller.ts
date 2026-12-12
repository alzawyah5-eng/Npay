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
