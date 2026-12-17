import {createDecipheriv,timingSafeEqual} from 'node:crypto';
import {onboardingKey} from '../../../database/onboarding.mjs';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpException,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import type { Pool, PoolClient } from "pg";
import { createHash } from "node:crypto";
import { authenticatedAccount, dashboardOrigin } from "./accounts.controller.js";

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const time =
  "to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')";
const fail = (message: string, status = 400) =>
  new HttpException(message, status);
const positive = (v: unknown) =>
  typeof v === "string" && /^[1-9][0-9]{0,11}$/.test(v);
type Row = { id: string; createdAt: string; [key: string]: unknown };
function fundingActions(r: Row): string[] {
  if (r.status === "REQUESTED" && !r.allocationId)
    return r.mobile && !r.walletAgentId ? ["reject"] : ["prepare", "reject"];
  if (r.mobile) return []; // An untracked legacy decision has no linked posting authority.
  if (r.status === "IN_REVIEW" && r.allocationStatus === "REQUESTED")
    return ["approve", "reject"];
  if ((r.status === "APPROVED" || r.status === "POST_FAILED") &&
      r.allocationStatus === "APPROVED" && !r.journalId)
    return ["post"];
  return [];
}
type Actor = { id: string; role: string };
type Fields = Record<string, unknown>;
function fields(raw: unknown, allowed: string[]): Fields {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    Object.keys(raw).some((k) => !allowed.includes(k))
  )
    throw fail("Unexpected command fields.");
  return raw as Fields;
}
function cursor(value: unknown) {
  if (value === undefined) return [null, null];
  if (typeof value !== "string" || value.length > 140)
    throw fail("Invalid page cursor.");
  const [at, id, ...rest] = Buffer.from(value, "base64url")
    .toString()
    .split("|");
  if (
    rest.length ||
    !uuid.test(id ?? "") ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(at) ||
    !Number.isFinite(Date.parse(at))
  )
    throw fail("Invalid page cursor.");
  return [at, id];
}
function proof(value: unknown) {
  if (typeof value !== "string" || !/^[A-Za-z0-9._~-]{16,512}$/.test(value))
    throw fail("Sign in with a named ledger operator for this action.", 403);
  return createHash("sha256").update(value).digest();
}
function reason(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 240)
    throw fail("Enter a reason of up to 240 characters.");
  return value.trim();
}

/** Authenticate and integrity-check a captured ID image before it reaches the dashboard. */
export function decryptMobileKycDocument(
  key: Buffer,
  encrypted: Buffer,
  digest: Buffer,
  context: string,
) {
  if (key.length !== 32 || encrypted.length <= 28 || digest.length !== 32)
    throw fail("The stored identity image could not be verified. It was not displayed.", 409);
  let bytes: Buffer;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, encrypted.subarray(0, 12));
    decipher.setAuthTag(encrypted.subarray(12, 28));
    decipher.setAAD(Buffer.from(context, "utf8"));
    bytes = Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]);
  } catch {
    throw fail("The stored identity image could not be authenticated. It was not displayed.", 409);
  }
  const actualDigest = createHash("sha256").update(bytes).digest();
  if (!timingSafeEqual(actualDigest, digest))
    throw fail("The stored identity image failed its integrity check. It was not displayed.", 409);
  const mime = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
    ? "image/png"
    : bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))
      ? "image/jpeg"
      : null;
  if (!mime)
    throw fail("The stored identity image format is unsupported. It was not displayed.", 409);
  return { mime, image: bytes.toString("base64") };
}

export function decryptMobileKycProfile(key: Buffer, encrypted: Buffer, context: string) {
  if (key.length !== 32 || encrypted.length <= 28)
    throw fail("The stored customer profile could not be verified.", 409);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, encrypted.subarray(0, 12));
    decipher.setAuthTag(encrypted.subarray(12, 28));
    decipher.setAAD(Buffer.from(context, "utf8"));
    const value: unknown = JSON.parse(Buffer.concat([
      decipher.update(encrypted.subarray(28)),
      decipher.final(),
    ]).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error("invalid profile payload");
    return value as Record<string, string>;
  } catch {
    throw fail("The stored customer profile could not be authenticated. No profile data was displayed.", 409);
  }
}

@Controller("v1/admin/workspace")
export class AdminWorkspaceController {
  constructor(@Inject("NPAY_ACCOUNT_POOL") private readonly pool: Pool) {}
  private async transaction<T>(
    req: Request,
    write: boolean | "audited-read",
    work: (db: PoolClient, actor: Actor) => Promise<T>,
  ) {
    if (
      write === true &&
      (!dashboardOrigin(req) ||
        !req.is("application/json"))
    )
      throw fail("Use the registered Npay dashboard origin.", 403);
    const db = await this.pool.connect();
    try {
      await db.query(
        write === "audited-read" ? "BEGIN ISOLATION LEVEL REPEATABLE READ" :
          write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
      );
      const actor = await authenticatedAccount(db, req, "admin");
      const result = await work(db, actor);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK");
      if (error instanceof HttpException) throw error;
      const code = (error as { code?: string }).code;
      if (code === "42703" && req.path.includes("/kyc/") && req.path.endsWith("/mobile-document"))
        throw fail("KYC document preview needs the latest Npay database migration. Apply pending migrations, then retry.", 503);
      if (code === "42501" && req.path.includes("/kyc/") &&
          (error as { routine?: string }).routine === "aclcheck_error")
        throw fail("A scoped KYC database permission is missing. Apply and verify the pending local Npay migrations, then retry.", 503);
      if (code === "42501" && req.method === "GET" && req.path.endsWith("/kyc") &&
          (error as { routine?: string }).routine === "aclcheck_error")
        throw fail("The KYC review-state database permission is missing. Apply and verify the pending local Npay migrations, then retry.", 503);
      if (code === "42501")
        throw fail(
          "This action requires a current ledger session with the correct role and organization.",
          403,
        );
      if (code === "P0002")
        throw fail(
          "The scoped record, wallet link or verified funding evidence is unavailable.",
          409,
        );
      if (code === "23514") {
        const dbError = error as { message?: string; constraint?: string };
        if (dbError.constraint === "ledger_accounts_balance_minor_check")
          throw fail("The source wallet has insufficient available capacity for this posting.", 409);
        if (dbError.message === "Insufficient, stale or ambiguous backing")
          throw fail("Posting requires sufficient, current and unambiguous funding evidence.", 409);
        if (dbError.message === "Independent verification evidence incomplete")
          throw fail("KYC approval needs customer consent, clear screening, a current ID, an active agent, passed reviews for both ID sides, and all three independent checks. Phone verification is not required for this temporary local onboarding flow.", 409);
        if (dbError.message === "KYC checklist has a mandatory requirement that is not passed")
          throw fail("KYC approval is blocked because at least one required checklist result is not approved. Review every required item, save the checklist, then retry.", 409);
        if (dbError.message === "Stale or unauthorized KYC decision")
          throw fail("This KYC case is no longer eligible for approval. It may have changed, been closed, or have a newer resubmission. Refresh the queue and open the latest case.", 409);
        if (dbError.message === "KYC checklist changes require a new open submission")
          throw fail("This KYC case is closed. Review the agent’s latest resubmission instead.", 409);
        if (dbError.message === "Stale request")
          throw fail("Another operator changed this request. Reload it before continuing.", 409);
      }
      if (
        code === "23514" ||
        code === "23505" ||
        code === "55000" ||
        code === "23503"
      )
        throw fail(
          "The record changed or its approval, balance or evidence requirements are unmet. Refresh and review.",
          409,
        );
      if (code === "22023" || code === "22003")
        throw fail("Invalid amount or command fields.");
      const dbError = error as {
        code?: string;
        constraint?: string;
        schema?: string;
        table?: string;
        column?: string;
        routine?: string;
        name?: string;
      };
      // Keep tokens, request bodies, customer data and PostgreSQL messages out
      // of logs. These identifiers locate migration/privilege failures without
      // exposing KYC material.
      console.error("Npay admin workspace database operation failed", JSON.stringify({
        route: req.path,
        code: dbError.code ?? null,
        constraint: dbError.constraint ?? null,
        schema: dbError.schema ?? null,
        table: dbError.table ?? null,
        column: dbError.column ?? null,
        routine: dbError.routine ?? null,
        errorType: dbError.name ?? "Error",
      }));
      throw fail("The Npay operational ledger is unavailable.", 503);
    } finally {
      db.release();
    }
  }
  @Post('kyc/:id/mobile-document') @HttpCode(200)
  async mobileDocument(@Req() req:Request,@Param('id') id:string) {
    const side=req.body?.side;
    if(!/^[a-f0-9-]{36}$/i.test(id)||!['front','back'].includes(side))throw fail('Invalid document reference.');
    return this.transaction(req,true,async (db,admin)=>{
      const {rows:[row]}=await db.query('SELECT * FROM npay_private.dashboard_mobile_document($1,$2,$3,$4)',
        [admin.id,proof(req.body?.operatorToken),id,side]);
      let key: Buffer;
      try {
        key=await onboardingKey(db);
      } catch {
        console.error("Npay KYC document key check failed", JSON.stringify({route:"mobile-document",stage:"key-integrity"}));
        throw fail("Npay could not verify its customer-encryption key. No identity image was displayed.",503);
      }
      return {side,...decryptMobileKycDocument(key,row.ciphertext,row.digest,row.account_id+'/'+row.request_id+'/'+side)};
    });
  }
  @Post('kyc/:id/mobile-profile') @HttpCode(200)
  async mobileProfile(@Req() req:Request,@Param('id') id:string){
    if(!uuid.test(id))throw fail('Invalid case reference.');
    return this.transaction(req,true,async(db,admin)=>{
      const {rows:[row]}=await db.query('SELECT * FROM npay_private.dashboard_mobile_profile($1,$2,$3)',[admin.id,proof(req.body?.operatorToken),id]);
      const {rows:[stored]}=await db.query('SELECT profile_ciphertext FROM npay_app.mobile_case_profiles WHERE account_id=$1 AND request_id=$2 AND case_id=$3',[row.account_id,row.request_id,id]);
      if(!stored)throw fail('Customer profile unavailable.',404);
      let key: Buffer;
      try {
        key=await onboardingKey(db);
      } catch {
        console.error("Npay KYC profile key check failed", JSON.stringify({route:"mobile-profile",stage:"key-integrity"}));
        throw fail("Npay could not verify its customer-encryption key. No profile data was displayed.",503);
      }
      return decryptMobileKycProfile(key,stored.profile_ciphertext,row.account_id+'/'+row.request_id+'/profile');
    });
  }
  @Post('kyc/:id/evidence') @HttpCode(200)
  async mobileEvidence(@Req() req:Request,@Param('id') id:string){
    const b=fields(req.body,['operatorToken','results','reason','idempotencyKey']);
    const required=['profile_name','profile_phone','profile_emirates_id','profile_nationality','profile_residence','profile_date_of_birth','profile_issue_date','profile_expiry_date','profile_address','profile_occupation','front_document','back_document','government_id','aml_review','identity_match','sanctions_screening','phone_verification','consent'];
    const results=b.results;
    if(!uuid.test(id)||!uuid.test(String(b.idempotencyKey))||!results||typeof results!=='object'||Array.isArray(results)||Object.keys(results).length!==required.length||
      required.some(k=>{const item=(results as Record<string,unknown>)[k];return !item||typeof item!=='object'||Array.isArray(item)||
        Object.keys(item).length!==2||!['PASS','FAIL','REVIEW','CORRECTION_REQUIRED'].includes(String((item as Record<string,unknown>).result))||
        typeof (item as Record<string,unknown>).reason!=='string'||!String((item as Record<string,unknown>).reason).trim()||String((item as Record<string,unknown>).reason).trim().length>240;})||
      Object.keys(results).some(k=>!required.includes(k)))throw fail('Choose one review status and a remark for every KYC requirement.');
    return this.transaction(req,true,async(db,admin)=>{
      const {rows:[saved]}=await db.query('SELECT npay_private.dashboard_mobile_review_checklist($1,$2,$3,$4::jsonb,$5,$6) AS result',
        [admin.id,proof(b.operatorToken),id,JSON.stringify(results),reason(b.reason),b.idempotencyKey]);
      return saved.result;
    });
  }
  @Post('kyc/:id/requirement') @HttpCode(200)
  async mobileRequirement(@Req() req:Request,@Param('id') id:string){
    const b=fields(req.body,['operatorToken','requirement','result','reason','idempotencyKey']);
    const requirements=['profile_name','profile_phone','profile_emirates_id','profile_nationality','profile_residence','profile_date_of_birth','profile_issue_date','profile_expiry_date','profile_address','profile_occupation','front_document','back_document','government_id','aml_review','identity_match','sanctions_screening','phone_verification','consent'];
    if(!uuid.test(id)||!requirements.includes(String(b.requirement))||!['PASS','FAIL','REVIEW','CORRECTION_REQUIRED'].includes(String(b.result))||
      !uuid.test(String(b.idempotencyKey))||typeof b.reason!=='string'||!b.reason.trim()||b.reason.trim().length>240)
      throw fail('Choose one valid result for this KYC requirement.');
    return this.transaction(req,true,async(db,admin)=>{
      const {rows:[saved]}=await db.query('SELECT npay_private.dashboard_mobile_review_requirement($1,$2,$3,$4,$5,$6,$7) AS result',
        [admin.id,proof(b.operatorToken),id,b.requirement,b.result,reason(b.reason),b.idempotencyKey]);
      return saved.result;
    });
  }
  @Post('customers/names') @HttpCode(200) @Header('Cache-Control','no-store')
  async directoryNames(@Req() req:Request){
    const ids:unknown=req.body?.caseIds;
    if(!Array.isArray(ids)||!ids.length||ids.length>50||ids.some(id=>typeof id!=='string'||!uuid.test(id)))
      throw fail('Invalid case references.');
    return this.transaction(req,true,async(db,admin)=>{
      const digest=proof(req.body?.operatorToken);
      const eligible=await db.query('SELECT npay_private.dashboard_mobile_cases($1,$2::uuid[]) AS id',[admin.id,[...new Set(ids)]]);
      if(!eligible.rowCount)return {items:[]};
      // Each lookup passes the same compliance session check and access audit as the profile view.
      const {rows}=await db.query(
        'SELECT p.account_id,p.request_id,p.case_id,p.profile_ciphertext FROM unnest($3::uuid[]) x(id) '+
        'CROSS JOIN LATERAL npay_private.dashboard_mobile_profile($1,$2,x.id) m '+
        'JOIN npay_app.mobile_case_profiles p ON p.account_id=m.account_id AND p.request_id=m.request_id AND p.case_id=x.id',
        [admin.id,digest,eligible.rows.map(r=>r.id)]);
      const key=await onboardingKey(db);
      return {items:rows.map(r=>({caseId:r.case_id,displayName:decryptMobileKycProfile(
        key,r.profile_ciphertext,r.account_id+'/'+r.request_id+'/profile').name}))};
    });
  }

  @Get(":section") @Header('Cache-Control','no-store')
  read(
    @Req() req: Request,
    @Param("section") section: string,
    @Query("cursor") next: unknown,
  ) {
    if (!["wallets", "topups", "customers", "kyc"].includes(section))
      throw fail("Unknown workspace.", 404);
    const [at, id] = cursor(next);
    return this.transaction(req, section === "customers" ? "audited-read" : false, async (db, actor) => {
      const agents = (section === "wallets" || section === "topups") ? (await db.query(
        `SELECT a.id,a.name,a.agent_code AS "agentCode",npay_private.dashboard_wallet_link($1,a.id) AS "walletAgentId"
         FROM npay_app.accounts a WHERE a.role='agent' ORDER BY a.created_at,a.id`,
        [actor.id],
      )).rows : [];
      const result = (section === "wallets"
        ? await db.query("SELECT npay_private.dashboard_agent_wallets($1,$2::uuid[],$3,$4) AS page",
          [actor.id, agents.map(a => a.id), at, id])
        : section === "topups"
        ? await db.query("SELECT npay_private.dashboard_topups($1,$2,$3) AS page", [actor.id, at, id])
        : await db.query("SELECT npay_private.dashboard_read($1,$2,$3,$4) AS page", [actor.id, section, at, id])
      ).rows[0].page;
      let rows: Row[] = result.items;
      if((section==='customers'||section==='kyc')&&rows.length){
        const info=await db.query(
          'SELECT d.row_id,d.customer_id AS "customerId",d.customer_code AS "customerCode",a.agent_code AS "agentCode",a.name AS "agentName" '+
          "FROM npay_private.directory_codes($1,$2,$3::uuid[]) d LEFT JOIN npay_app.accounts a ON a.id=d.account_id AND a.role='agent'",
          [actor.id,section,rows.map(r=>r.id)]);
        const codes=new Map(info.rows.map(({row_id,...fields})=>[row_id,fields]));
        rows=rows.map(r=>({...r,...codes.get(r.id)}));
        const ids=rows.map(r=>section==='kyc'?r.id:r.caseId).filter((v):v is string=>typeof v==='string'&&uuid.test(v));
        if(ids.length){const fixtures=await db.query('SELECT npay_private.dashboard_fixture_cases($1,$2::uuid[]) AS id',[actor.id,ids]);
          const hidden=new Set<string>(fixtures.rows.map((r:{id:string})=>r.id));
          rows=rows.filter(r=>!hidden.has(section==='kyc'?r.id:typeof r.caseId==='string'?r.caseId:''));}
      }
      if(section==='kyc'&&rows.length){
        const registered=await db.query('SELECT npay_private.dashboard_mobile_cases($1,$2::uuid[]) AS id',[actor.id,rows.map(r=>r.id)]);
        const mobile=new Set(registered.rows.map(r=>r.id));
        const snapshot=await db.query('SELECT case_id,disputed_fields FROM npay_app.mobile_case_profiles WHERE case_id=ANY($1::uuid[])',[[...mobile]]);
        const disputed=new Map(snapshot.rows.map(r=>[r.case_id,r.disputed_fields]));
        const reviewState=await db.query('SELECT * FROM npay_private.dashboard_kyc_review_state($1,$2::uuid[])',[actor.id,rows.map(r=>r.id)]);
        const byCase=new Map(reviewState.rows.map(r=>[r.case_id,r]));
        rows=rows.map(r=>{const state=byCase.get(r.id);const results=state?.results??{};
          const checks=new Set<string>(Array.isArray(r.checks)?r.checks.filter((value):value is string=>typeof value==='string'):[]);
          if(results.aml_review==='PASS')checks.add('AML');else if(results.aml_review)checks.delete('AML');
          const screeningClear=results.sanctions_screening ? results.sanctions_screening==='PASS' : r.screeningClear;
          return {...r,checks:[...checks],screeningClear,mobileEvidence:mobile.has(r.id),disputedFields:disputed.get(r.id)??[],
          requirementResults:results,requirementHistory:state?.history??[],checklistStatus:state?.checklist_status??'PENDING_REVIEW',
          correctionRequest:state?.correction??null,correctionResponseCaseId:state?.response_case_id??null};});
      }
      if (section === "wallets") {
        result.mobileAgents = agents;
        if (agents.length) result.mobileAgent = agents[0];
      }
      if (section === "topups") {
        const recoveryItems = (await db.query(
          "SELECT npay_private.dashboard_recovery_requests($1) AS items", [actor.id],
        )).rows[0].items;
        const recoveryAccounts = [...new Set((recoveryItems as {accountId:string}[]).map(r => r.accountId))];
        const recoveryNames = recoveryAccounts.length
          ? new Map((await db.query('SELECT id,name FROM npay_app.accounts WHERE id=ANY($1::uuid[])', [recoveryAccounts])).rows.map(r => [r.id,r.name]))
          : new Map<string,string>();
        result.recoveryRequests = (recoveryItems as {accountId:string}[]).map(r => ({...r,agent:recoveryNames.get(r.accountId) ?? 'Agent'}));
        const mobile = await db.query(
          `SELECT r.id,a.name AS agent,r.account_id AS "accountId",r.amount_minor::text AS "amountMinor",
          CASE r.status WHEN 'pending' THEN 'REQUESTED' ELSE upper(r.status) END AS status,1 AS version,${time} AS "createdAt",
          true AS mobile, true AS "requesterDocumentRequired", d.sha256 AS "receiptDigest",
          npay_private.dashboard_wallet_link($1,r.account_id) AS "walletAgentId",x.reason,x.created_at AS "rejectedAt"
          FROM npay_app.top_up_requests r JOIN npay_app.accounts a ON a.id=r.account_id AND a.role='agent'
          LEFT JOIN npay_app.top_up_rejections x ON x.request_id=r.id
          LEFT JOIN npay_app.top_up_receipts d ON d.request_id=r.id
          WHERE NOT r.ledger_tracked AND ($2::timestamptz IS NULL OR (r.created_at,r.id)<($2,$3::uuid))
          ORDER BY r.created_at DESC,r.id DESC LIMIT 51`,
          [actor.id, at, id],
        );
        // Keep the submitting agent's name and submission time after the mobile request is imported.
        const { rows: submitted } = await db.query(
          `SELECT r.id,a.name,r.created_at AS "submittedAt",d.sha256 FROM npay_app.top_up_requests r
           JOIN npay_app.accounts a ON a.id=r.account_id LEFT JOIN npay_app.top_up_receipts d ON d.request_id=r.id
           WHERE r.ledger_tracked AND r.id=ANY($1::uuid[])`,
          [rows.map(r => r.id)],
        );
        const originals = new Map(submitted.map(r => [r.id,r]));
        rows = [...rows.map(r => {
          const source = originals.get(r.id);
          return source ? {...r,agent:source.name,submittedAt:source.submittedAt,requesterDocumentRequired:true,receiptDigest:source.sha256} : r;
        }), ...mobile.rows].sort(
          (a, b) =>
            b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
        );
      }
      const items = rows.slice(0, 50),
        last = items.at(-1);
      if (section === "customers" && items.length) {
        // Audit only this page. Never return the profile or decrypt the pagination lookahead.
        const { rows: profiles } = await db.query(
          `SELECT d.customer_id,d.case_id,d.account_id,d.request_id,p.profile_ciphertext
           FROM npay_private.dashboard_directory_names($1,$2::uuid[]) d
           JOIN npay_app.mobile_case_profiles p
             ON (p.account_id,p.request_id,p.case_id)=(d.account_id,d.request_id,d.case_id)`,
          [actor.id, items.map(row => row.id)],
        );
        if (profiles.length) {
          const key = await onboardingKey(db);
          const byCustomer = new Map(profiles.map(p => [p.customer_id, p]));
          for (const item of items) {
            const p = byCustomer.get(item.id);
            if (!p || p.case_id !== item.caseId) continue;
            const { name } = decryptMobileKycProfile(key, p.profile_ciphertext, p.account_id + "/" + p.request_id + "/profile");
            if (typeof name === "string" && name.trim()) item.displayName = name.trim();
          }
        }
      }
      return {
        ...result,
        items: section === "topups" ? items.map(r => ({...r,availableActions:fundingActions(r)})) : items,
        nextCursor:
          rows.length > 50 && last
            ? Buffer.from(last.createdAt + "|" + last.id).toString("base64url")
            : null,
      };
    });
  }
  @Get("wallets/:id/activity")
  activity(@Req() req: Request, @Param("id") id: string) {
    if (!uuid.test(id)) throw fail("Invalid wallet reference.");
    return this.transaction(
      req,
      false,
      async (db, actor) =>
        (
          await db.query(
            "SELECT npay_private.dashboard_wallet_activity($1,$2) AS history",
            [actor.id, id],
          )
        ).rows[0].history,
    );
  }
  @Post("wallets/:agent/allocations/:id")
  allocation(
    @Req() req: Request,
    @Param("agent") agent: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const b = fields(raw, [
      "action",
      "operatorToken",
      "amountMinor",
      "version",
    ]);
    if (
      !uuid.test(agent) ||
      !uuid.test(id) ||
      !["ALLOCATE", "RECOVER", "approve", "post"].includes(String(b.action))
    )
      throw fail("Invalid allocation command.");
    const create = b.action === "ALLOCATE" || b.action === "RECOVER";
    if (
      create
        ? !positive(b.amountMinor)
        : !Number.isSafeInteger(b.version) || Number(b.version) < 1
    )
      throw fail("Check the amount or allocation version.");
    return this.transaction(
      req,
      true,
      async (db, actor) => {
        if (create) {
          const linked = await db.query(
            `SELECT 1 FROM npay_app.accounts WHERE role='agent'
             AND npay_private.dashboard_wallet_link($1,id)=$2::uuid LIMIT 1`,
            [actor.id, agent],
          );
          if (!linked.rowCount) throw fail("Registered agent wallet unavailable.", 404);
        }
        return (await db.query(
            "SELECT npay_private.dashboard_allocation($1,$2,$3,$4,$5,$6,$7) AS status",
            [
              actor.id,
              proof(b.operatorToken),
              agent,
              id,
              b.action,
              create ? b.amountMinor : null,
              create ? null : b.version,
            ],
          )).rows[0];
      },
    );
  }
  @Post("wallets/open")
  open(@Req() req: Request, @Body() raw: unknown) {
    const b = fields(raw, ["branchId", "limitMinor", "accountId"]);
    if (
      !uuid.test(String(b.branchId)) ||
      !uuid.test(String(b.accountId)) ||
      !positive(b.limitMinor)
    )
      throw fail("Select a branch, enrolled agent and positive AED limit.");
    return this.transaction(req, true, async (db, actor) => {
      if (
        !(
          await db.query(
            process.env.NPAY_ENV === "staging" ? "SELECT id FROM npay_app.lock_staging_agent($1,NULL)" :
            "SELECT id FROM npay_app.accounts WHERE id=$1 AND role='agent' FOR SHARE",
            [b.accountId],
          )
        ).rowCount
      )
        throw fail("Enrolled agent unavailable.", 404);
      return (
        await db.query(
          "SELECT npay_private.dashboard_open_wallet($1,$2,$3,$4) AS id",
          [actor.id, b.accountId, b.branchId, b.limitMinor],
        )
      ).rows[0];
    });
  }
  @Get("topups/:id/evidence")
  fundingEvidence(@Req() req: Request, @Param("id") id: string) {
    if (!uuid.test(id)) throw fail("Invalid top-up reference.");
    return this.transaction(req, false, async (db, actor) => {
      try {
        return (await db.query("SELECT npay_private.dashboard_topup_evidence($1,$2) AS evidence", [actor.id, id])).rows[0].evidence;
      } catch (e) {
        if ((e as {code?: string}).code === "P0002") throw fail("Funding evidence is unavailable for this request.", 404);
        throw e;
      }
    });
  }

  @Post("topups/:id/:action")
  funding(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("action") action: string,
    @Body() raw: unknown,
  ) {
    if (
      !uuid.test(id) ||
      !["prepare", "approve", "post", "reject"].includes(action)
    )
      throw fail("Invalid funding command.");
    const allowed = ["version", "operatorToken"];
    if (action === "reject") allowed.push("reason");
    if (action === "post") allowed.push("reviewedSnapshotId");
    if (action !== "reject") allowed.push("reviewedReceiptDigest");
    const b = fields(raw, allowed);
    if (!Number.isSafeInteger(b.version) || Number(b.version) < 1 || Number(b.version) > 2147483647)
      throw fail("Request version required.");
    const why = action === "reject" ? reason(b.reason) : null;
    return this.transaction(req, true, async (db, actor) => {
      const {
        rows: [r],
      } = await db.query(
        "SELECT account_id,amount_minor::text,status,ledger_tracked FROM npay_app.top_up_requests WHERE id=$1 FOR UPDATE",
        [id],
      );
      if (r && !r.ledger_tracked && action === "reject") {
        if (b.version !== 1) throw fail("Refresh this request.", 409);
        if (r.status === "rejected") {
          const prior = await db.query(
            "SELECT 1 FROM npay_app.top_up_rejections WHERE request_id=$1 AND admin_id=$2 AND reason=$3",
            [id, actor.id, why],
          );
          if (!prior.rowCount)
            throw fail("A different decision is already recorded.", 409);
        } else {
          if (r.status !== "pending")
            throw fail("Request already processed.", 409);
          await db.query(
            "INSERT INTO npay_app.top_up_rejections(request_id,admin_id,reason) VALUES($1,$2,$3)",
            [id, actor.id, why],
          );
          await db.query(
            "UPDATE npay_app.top_up_requests SET status='rejected' WHERE id=$1",
            [id],
          );
        }
        return { status: "REJECTED" };
      }
      if (
        r &&
        !r.ledger_tracked &&
        (action !== "prepare" || r.status !== "pending")
      )
        throw fail("This request cannot enter that funding state.", 409);
      const operatorProof = proof(b.operatorToken);
      if (r && action !== "reject") {
        const {rows:[receipt]} = await db.query(`SELECT d.sha256,EXISTS(
          SELECT FROM npay_app.top_up_receipt_access a WHERE a.request_id=d.request_id
          AND a.sha256=d.sha256 AND a.admin_id=$2 AND a.action='download') AS opened
          FROM npay_app.top_up_receipts d WHERE d.request_id=$1`,[id,actor.id]);
        if (!receipt) throw fail("The requesting agent must attach a PDF, JPEG or PNG to this request in Wallet top-up.",409);
        if (!receipt.opened || b.reviewedReceiptDigest!==receipt.sha256)
          throw fail("Open and review this request’s supporting document before continuing.",409);
      }
      if (action === "post" && (typeof b.reviewedSnapshotId !== "string" || !uuid.test(b.reviewedSnapshotId)))
        throw fail("Review the provider balance evidence before posting.");
      const result = (
        await db.query(
          "SELECT npay_private.dashboard_funding($1,$2,$3,$4,$5,$6,$7,$8) AS status",
          [
            actor.id,
            operatorProof,
            action,
            id,
            b.version,
            r?.account_id ?? null,
            r?.amount_minor ?? null,
            why,
          ],
        )
      ).rows[0];
      if (action === "post") {
        // Check the snapshot the journal actually used before committing any debit or credit.
        const {rows: [posted]} = await db.query(
          "SELECT npay_private.dashboard_topup_evidence($1,$2)->'snapshot'->>'id' AS snapshot",
          [actor.id,id],
        );
        if (posted.snapshot !== (b.reviewedSnapshotId as string).toLowerCase())
          throw fail("The backing evidence changed. Refresh the evidence and review it again.", 409);
      }
      if (r)
        await db.query(
          "UPDATE npay_app.top_up_requests SET ledger_tracked=true,status=lower($2) WHERE id=$1",
          [id, result.status],
        );
      if (r && action !== "reject")
        await db.query(`INSERT INTO npay_app.top_up_receipt_access(request_id,sha256,admin_id,action)
          VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[id,b.reviewedReceiptDigest,actor.id,action]);
      return result;
    });
  }
  @Post("kyc/:id/decision")
  review(@Req() req: Request, @Param("id") id: string, @Body() raw: unknown) {
    const b = fields(raw, ["version", "operatorToken", "decision", "reason", "corrections"]);
    if (
      !uuid.test(id) ||
      !Number.isSafeInteger(b.version) ||
      Number(b.version) < 1 ||
      !["APPROVED", "REJECTED", "CHANGES_REQUIRED", "COMPLIANCE_REVIEW"].includes(String(b.decision))
    )
      throw fail("Invalid case decision.");
    const corrections=Array.isArray(b.corrections)?b.corrections:[];
    const allowedFields=['name','phone','emiratesId','nationality','residence','dateOfBirth','issueDate','expiryDate','address','occupation'];
    if(corrections.length>12||corrections.some(item=>!item||typeof item!=='object'||Array.isArray(item)||
      Object.keys(item).some(k=>!['type','key','reason'].includes(k))||typeof (item as Record<string,unknown>).reason!=='string'||
      !String((item as Record<string,unknown>).reason).trim()||String((item as Record<string,unknown>).reason).trim().length>240||
      !((item as Record<string,unknown>).type==='PROFILE_FIELD'&&allowedFields.includes(String((item as Record<string,unknown>).key))||
        (item as Record<string,unknown>).type==='DOCUMENT_SIDE'&&['front','back'].includes(String((item as Record<string,unknown>).key)))))
      throw fail('Choose the exact profile fields or ID sides that need correction.');
    if(b.decision==='CHANGES_REQUIRED'&&corrections.length===0)throw fail('Select at least one field or ID image side to request correction.');
    if(b.decision!=='CHANGES_REQUIRED'&&corrections.length!==0)throw fail('Correction items are only valid for a correction request.');
    return this.transaction(
      req,
      true,
      async (db, actor) => {
        const operatorProof=proof(b.operatorToken);
        await db.query("SELECT set_config('npay.customer_phone_verification_required',$1,true)",[process.env.NPAY_CUSTOMER_PHONE_VERIFICATION_REQUIRED==='true'?'true':'false']);
        if(b.decision==='APPROVED'&&process.env.NPAY_CUSTOMER_PHONE_VERIFICATION_REQUIRED==='true'){
          const {rows:[phone]}=await db.query(
            'SELECT npay_private.dashboard_customer_phone_verified($1,$2,$3) AS verified',
            [actor.id,operatorProof,id],
          );
          if(!phone?.verified)throw fail('Verify the customer phone by SMS before approving this onboarding case.',409);
        }
        if(b.decision==='COMPLIANCE_REVIEW'){
          const {rows:[reviewed]}=await db.query('SELECT npay_private.dashboard_kyc_mark_review($1,$2,$3,$4,$5) AS status',
            [actor.id,operatorProof,id,b.version,reason(b.reason)]);
          return reviewed;
        }
        const result=(
          await db.query(
            "SELECT npay_private.dashboard_kyc_with_corrections($1,$2,$3,$4,$5,$6,$7::jsonb) AS status",
            [
              actor.id,
              operatorProof,
              id,
              b.version,
              b.decision,
              reason(b.reason),
              JSON.stringify(corrections),
            ],
          )
        ).rows[0];
        if(b.decision==='APPROVED'&&(await db.query('SELECT FROM npay_app.mobile_case_profiles WHERE case_id=$1 AND cardinality(disputed_fields)>0',[id])).rowCount)
          throw fail('Resolve the manual field differences in a new revision before approval.',409);
        return result;
      },
    );
  }
}
