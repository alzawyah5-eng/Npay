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
import { randomBytes, createDecipheriv, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import type { Pool, PoolClient } from "pg";
import { authenticatedAccount, channelGuard } from "./accounts.controller.js";
import {
  digest,
  hashPassword,
  matchesPassword,
} from "../../../database/accounts.mjs";
import { onboardingKey, seal } from "../../../database/onboarding.mjs";
import { totp, enrollmentUri } from "../../../packages/security/index.mjs";

const bad = (m: string, s = 400) => new HttpException(m, s);
const tokenCode = /^[A-Za-z0-9_-]{43}$/;
async function transaction<T>(pool: Pool, fn: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
function openSecret(cipher: Buffer, key: Buffer, id: string) {
  const aes = createDecipheriv("aes-256-gcm", key, cipher.subarray(0, 12));
  aes.setAAD(Buffer.from(id + "/authenticator"));
  aes.setAuthTag(cipher.subarray(12, 28));
  return Buffer.concat([aes.update(cipher.subarray(28)), aes.final()]);
}
export async function verifyAgentFactor(
  db: PoolClient,
  id: string,
  key: Buffer,
  code: unknown,
  action: "verify" | "enroll" | "disable" = "verify",
) {
  const {
    rows: [a],
  } = await db.query(
    "SELECT *,expires_at>now() AS current FROM npay_app.agent_authenticator WHERE account_id=$1 FOR UPDATE",
    [id],
  );
  const enroll = action === "enroll";
  if (action === "verify" && !a?.enabled) return;
  if (action === "disable" && !a?.enabled)
    throw bad("Authenticator is already off.", 409);
  if (enroll && (!a || a.enabled || !a.current))
    throw bad("Start authenticator setup again.", 409);
  if (typeof code !== "string" || !/^\d{6}$/.test(code))
    throw bad("Enter your authenticator code.", enroll ? 400 : 401);
  const secret = openSecret(a.secret_ciphertext, key, id);
  const now = Math.floor(Date.now() / 30000);
  try {
    const found = [now, now - 1, now + 1].find(
      (n) =>
        n > Number(a.last_counter) &&
        timingSafeEqual(
          Buffer.from(totp(secret.toString("hex"), n * 30000)),
          Buffer.from(code),
        ),
    );
    if (found == null)
      throw bad("Use a fresh authenticator code.", enroll ? 400 : 401);
    if (action === "disable") {
      // Invalidate the setup and discard the old secret with the existing column grants.
      await db.query(
        "UPDATE npay_app.agent_authenticator SET enabled=false,secret_ciphertext=''::bytea,expires_at='-infinity',last_counter=-1 WHERE account_id=$1",
        [id],
      );
      return;
    }
    await db.query(
      "UPDATE npay_app.agent_authenticator SET last_counter=$2,enabled=true WHERE account_id=$1",
      [id, found],
    );
  } finally {
    secret.fill(0);
  }
}
function newPassword(p: unknown): string {
  if (typeof p !== "string" || p.length < 12 || p.length > 128)
    throw bad("Use a password of 12 to 128 characters.");
  return p;
}

@Controller("v1/mobile/agent-access")
export class AgentAccessController {
  constructor(@Inject("NPAY_ACCOUNT_POOL") private readonly db: Pool) {}
  private async confirmCurrentPassword(db: PoolClient, id: string, password: unknown) {
    const {rows: [account]} = await db.query(
      process.env.NPAY_ENV === "staging" ? "SELECT password_hash FROM npay_app.lock_staging_agent($1,NULL)" : "SELECT password_hash FROM npay_app.accounts WHERE id=$1 FOR UPDATE",
      [id],
    );
    if (!account || !(await matchesPassword(password, account.password_hash)))
      throw bad("Current password is incorrect.", 403);
  }
  private async revokeOtherSessions(db: PoolClient, id: string, req: Request) {
    const tokenDigest = digest(req.get("Authorization")!.slice(7));
    // Keep this session stable through commit, including when a refresh races the change.
    const current = await db.query(
      "SELECT token_digest FROM npay_app.sessions WHERE account_id=$1 AND token_digest=$2 AND channel='mobile' AND expires_at>clock_timestamp() FOR UPDATE",
      [id, tokenDigest],
    );
    if (!current.rowCount) throw bad("Sign in again.", 401);
    await db.query(
      "DELETE FROM npay_app.sessions WHERE account_id=$1 AND token_digest<>$2 AND channel='mobile'",
      [id, tokenDigest],
    );
  }
  @Get("security") async security(@Req() req: Request) {
    const a = await authenticatedAccount(this.db, req, "agent");
    const {
      rows: [r],
    } = await this.db.query(
      `SELECT EXISTS(SELECT FROM npay_app.agent_authenticator WHERE account_id=$1 AND enabled) AS enrolled,
      (SELECT count(*)::integer FROM npay_app.sessions WHERE account_id=$1 AND channel='mobile' AND expires_at>now()) AS sessions`,
      [a.id],
    );
    return r;
  }
  @Post("enrollment") @HttpCode(200) async enroll(@Req() req: Request) {
    const a = await authenticatedAccount(this.db, req, "agent"),
      key = await onboardingKey(this.db);
    return transaction(this.db, async (db) => {
      await this.confirmCurrentPassword(db, a.id, req.body?.password);
      const secret = randomBytes(20);
      try {
        const set = await db.query(
          `INSERT INTO npay_app.agent_authenticator AS f(account_id,secret_ciphertext,expires_at) VALUES($1,$2,now()+interval '10 minutes')
          ON CONFLICT(account_id) DO UPDATE SET secret_ciphertext=excluded.secret_ciphertext,expires_at=excluded.expires_at,last_counter=-1 WHERE NOT f.enabled RETURNING account_id`,
          [a.id, seal(key, secret, a.id + "/authenticator")],
        );
        if (!set.rowCount)
          throw bad("An authenticator is already enrolled.", 409);
        return { otpauthUri: enrollmentUri(a.email, secret.toString("hex")) };
      } finally {
        secret.fill(0);
      }
    });
  }
  @Post("confirm") @HttpCode(200) async confirm(@Req() req: Request) {
    const a = await authenticatedAccount(this.db, req, "agent"),
      key = await onboardingKey(this.db);
    await transaction(this.db, async (db) => {
      await db.query(
        process.env.NPAY_ENV === "staging" ? "SELECT id FROM npay_app.lock_staging_agent($1,NULL)" : "SELECT id FROM npay_app.accounts WHERE id=$1 FOR UPDATE",
        [a.id],
      );
      await verifyAgentFactor(db, a.id, key, req.body?.code, "enroll");
      await this.revokeOtherSessions(db, a.id, req);
    });
    return { enrolled: true };
  }
  @Post("disable") @HttpCode(200) async disable(@Req() req: Request) {
    const a = await authenticatedAccount(this.db, req, "agent");
    const key = await onboardingKey(this.db);
    return transaction(this.db, async (db) => {
      await this.confirmCurrentPassword(db, a.id, req.body?.password);
      await verifyAgentFactor(db, a.id, key, req.body?.code, "disable");
      await this.revokeOtherSessions(db, a.id, req);
      return { enrolled: false };
    });
  }
  @Post("request-recovery") @HttpCode(200) async requestRecovery(
    @Req() req: Request,
  ) {
    channelGuard(req);
    const email = req.body?.email;
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    )
      throw bad("Enter your registered email.");
    await this.db.query(
      `INSERT INTO npay_app.agent_recovery_requests(account_id) SELECT id FROM npay_app.accounts WHERE email=$1 AND role='agent'
      ON CONFLICT(account_id) DO UPDATE SET requested_at=now() WHERE npay_app.agent_recovery_requests.requested_at < now()-interval '15 minutes'`,
      [email.trim().toLowerCase()],
    );
    return { accepted: true };
  }
  @Post("redeem") @HttpCode(200) async redeem(@Req() req: Request) {
    channelGuard(req);
    const b = req.body ?? {},
      password = newPassword(b.password);
    if (
      typeof b.reference !== "string" ||
      !tokenCode.test(b.reference) ||
      typeof b.email !== "string" ||
      b.email.length > 254 ||
      !["activation", "recovery"].includes(b.purpose)
    )
      throw bad("Invitation or recovery reference unavailable.", 400);
    const key = await onboardingKey(this.db);
    return transaction(this.db, async (db) => {
      const {
        rows: [a],
      } = await db.query(
        process.env.NPAY_ENV === "staging" ? "SELECT id FROM npay_app.lock_staging_agent(NULL,$1)" : "SELECT id FROM npay_app.accounts WHERE email=$1 AND role='agent' FOR UPDATE",
        [b.email.trim().toLowerCase()],
      );
      if (!a) throw bad("Invitation or recovery reference unavailable.", 400);
      const used = await db.query(
        `UPDATE npay_app.agent_access_codes SET used_at=now() WHERE account_id=$1 AND digest=$2 AND purpose=$3 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp() RETURNING account_id`,
        [a.id, digest(b.reference), b.purpose],
      );
      if (!used.rowCount)
        throw bad("Invitation or recovery reference unavailable.", 400);
      await verifyAgentFactor(db, a.id, key, b.code);
      const passwordHash=await hashPassword(password);
      if(process.env.NPAY_ENV==="staging")
        await db.query("SELECT npay_app.reset_staging_agent($1,$2,$3)",[a.id,passwordHash,digest(b.reference)]);
      else await db.query("UPDATE npay_app.accounts SET password_hash=$2 WHERE id=$1",[a.id,passwordHash]);
      await db.query(
        "DELETE FROM npay_app.sessions WHERE account_id=$1 AND channel='mobile'",
        [a.id],
      );
      await db.query(
        process.env.NPAY_ENV === "staging" ? "SELECT npay_app.clear_staging_recovery($1)" : "DELETE FROM npay_app.agent_recovery_requests WHERE account_id=$1",
        [a.id],
      );
      if (b.purpose === "activation") {
        const { rows: [state] } = await db.query(
          "SELECT npay_private.mobile_workspace($1,'home',NULL,NULL)->'wallet' AS wallet",
          [a.id],
        );
        return { updated: true, walletStatus: state.wallet?.restricted ? "RESTRICTED" : state.wallet?.status ?? null };
      }
      return { updated: true };
    });
  }
}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
async function activationSetup(db: Pool | PoolClient, admin: string, agent: string) {
  const { rows: [r] } = await db.query(
    `SELECT npay_private.dashboard_agent_wallets($1,ARRAY[a.id],NULL,NULL) AS page,
            npay_private.mobile_workspace(a.id,'home',NULL,NULL)->'wallet' AS mobile
     FROM npay_app.accounts a WHERE a.id=$2 AND a.role='agent'`,
    [admin, agent],
  );
  if (!r) throw bad("Agent unavailable.", 404);
  const mapped = r.page.items[0];
  return {
    branches: r.page.branches as { id: string; name: string }[],
    wallet: mapped ? { id: mapped.id as string, status: mapped.status as string,
      restricted: r.mobile?.restricted !== false } : null,
  };
}
const referenceColumns = `issuance_id AS id, purpose, issued_at AS "issuedAt", expires_at AS "expiresAt",
  CASE WHEN used_at IS NOT NULL THEN 'USED' WHEN revoked_at IS NOT NULL THEN 'REVOKED'
       WHEN expires_at <= clock_timestamp() THEN 'EXPIRED' ELSE 'ACTIVE' END AS status`;

@Controller("v1/admin/agent-access")
export class AdminAgentAccessController {
  constructor(@Inject("NPAY_ACCOUNT_POOL") private readonly db: Pool) {}
  @Get("recovery") async recovery(@Req() req: Request) {
    await authenticatedAccount(this.db, req, "admin");
    const result = await this.db
      .query(`SELECT a.id, a.name, a.email, r.requested_at AS "requestedAt"
      FROM npay_app.agent_recovery_requests r JOIN npay_app.accounts a ON a.id=r.account_id
      WHERE a.role='agent' ORDER BY r.requested_at DESC, a.id LIMIT 100`);
    return { items: result.rows };
  }

  @Get(":agentId/reference") async current(
    @Req() req: Request,
    @Param("agentId") id: string,
  ) {
    const admin = await authenticatedAccount(this.db, req, "admin");
    if (!uuid.test(id)) throw bad("Invalid agent reference.");
    const result = await this.db.query(
      "SELECT " +
        referenceColumns +
        " FROM npay_app.agent_access_codes WHERE account_id=$1",
      [id],
    );
    const activation = req.query?.purpose === "activation"
      ? await activationSetup(this.db, admin.id, id) : undefined;
    return { issuance: result.rows[0] ?? null, ...(activation && { activation }) };
  }

  private async confirmAdmin(req: Request) {
    const admin = await authenticatedAccount(this.db, req, "admin");
    const credential = await this.db.query(
      "SELECT password_hash FROM npay_app.accounts WHERE id=$1 AND role='admin'",
      [admin.id],
    );
    if (
      !credential.rowCount ||
      !(await matchesPassword(
        req.body?.adminPassword,
        credential.rows[0].password_hash,
      ))
    ) {
      throw new HttpException(
        {
          code: "ADMIN_CONFIRMATION_FAILED",
          message:
            "Enter the password you use to sign in to this master admin dashboard.",
        },
        403,
      );
    }
    return admin;
  }

  @Post(":agentId/issue") @HttpCode(200) async issue(
    @Req() req: Request,
    @Param("agentId") id: string,
  ) {
    const admin = await this.confirmAdmin(req),
      b = req.body;
    if (
      !uuid.test(id) ||
      !["activation", "recovery"].includes(b.purpose) ||
      b.identityChecked !== true ||
      (b.replaceId != null &&
        (typeof b.replaceId !== "string" || !uuid.test(b.replaceId)))
    )
      throw bad("Confirm the agent identity and purpose.");
    if (b.purpose === "recovery" && (b.branchId !== undefined || b.limitMinor !== undefined))
      throw bad("Wallet settings apply only to activation.");
    return transaction(this.db, async (db) => {
      const account = await db.query(
        process.env.NPAY_ENV === "staging" ? "SELECT id FROM npay_app.lock_staging_agent($1,NULL)" : "SELECT id FROM npay_app.accounts WHERE id=$1 AND role='agent' FOR UPDATE",
        [id],
      );
      if (!account.rowCount) throw bad("Agent unavailable.", 404);
      const current = (
        await db.query(
          "SELECT " +
            referenceColumns +
            " FROM npay_app.agent_access_codes WHERE account_id=$1 FOR UPDATE",
          [id],
        )
      ).rows[0];
      if (
        (current?.status === "ACTIVE" && current.id !== b.replaceId) ||
        (b.replaceId &&
          (b.replaceId !== current?.id || current.status !== "ACTIVE"))
      )
        throw bad(
          "The reference changed. Review its current status before issuing another.",
          409,
        );
      let wallet: { id: string; status: string; restricted: boolean } | null = null;
      if (b.purpose === "activation") {
        const setup = await activationSetup(db, admin.id, id);
        wallet = setup.wallet;
        if (wallet && (wallet.status !== "ACTIVE" || wallet.restricted))
          throw bad("The wallet is restricted. Review its status before issuing an activation reference.", 409);
        if (wallet && (b.branchId !== undefined || b.limitMinor !== undefined))
          throw bad("The agent already has a wallet. Refresh before issuing the reference.", 409);
        if (!wallet) {
          if (!setup.branches.some(branch => branch.id === b.branchId) ||
              typeof b.limitMinor !== "string" || !/^[1-9][0-9]{0,11}$/.test(b.limitMinor))
            throw bad("Select an authorized branch and enter a positive AED transaction limit.");
          const { rows: [opened] } = await db.query(
            "SELECT npay_private.dashboard_open_wallet($1,$2,$3,$4) AS id",
            [admin.id, id, b.branchId, b.limitMinor],
          );
          wallet = { id: opened.id, status: "ACTIVE", restricted: false };
        }
      }
      const reference = randomBytes(32).toString("base64url");
      const saved = await db.query(
        `INSERT INTO npay_app.agent_access_codes AS c(account_id,issued_by,digest,purpose,expires_at)
        VALUES($1,$2,$3,$4,clock_timestamp()+interval '30 minutes')
        ON CONFLICT(account_id) DO UPDATE SET issuance_id=excluded.issuance_id, issued_by=excluded.issued_by,
        digest=excluded.digest,purpose=excluded.purpose,expires_at=excluded.expires_at,issued_at=clock_timestamp(),used_at=NULL,revoked_at=NULL
        RETURNING ` + referenceColumns,
        [id, admin.id, digest(reference), b.purpose],
      );
      return {
        reference,
        expiresAt: saved.rows[0].expiresAt,
        issuance: saved.rows[0],
        ...(wallet && { wallet }),
      };
    }).catch((e: unknown) => {
      if ((e as { constraint?: string })?.constraint === "agent_activation_wallet")
        throw bad("The wallet is restricted. Review its status before issuing an activation reference.", 409);
      throw e;
    });
  }

  @Post(":agentId/revoke") @HttpCode(200) async revoke(
    @Req() req: Request,
    @Param("agentId") id: string,
  ) {
    await this.confirmAdmin(req);
    const issuance = req.body?.issuanceId;
    if (!uuid.test(id) || typeof issuance !== "string" || !uuid.test(issuance))
      throw bad("Invalid reference selection.");
    const result = await this.db.query(
      `UPDATE npay_app.agent_access_codes SET revoked_at=clock_timestamp()
      WHERE account_id=$1 AND issuance_id=$2 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()
      RETURNING ` + referenceColumns,
      [id, issuance],
    );
    if (!result.rowCount)
      throw bad("This reference is no longer active. Refresh its status.", 409);
    return { issuance: result.rows[0] };
  }
}
