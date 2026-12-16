import { HttpException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { sandboxAccount } from "../../../integrations/finxplorconnect/monitor.mjs";

const destinations = { USD: ["BDT", "INR", "PKR"], AED: ["BDT", "INR", "PKR", "PHP"] };
export const simulatedAedServiceFeeMinor = 500;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const conflict = (message: string) => new HttpException(message, 409);
const fields = `id,base_currency AS "baseCurrency",currency,revision,source,trim_scale(rate)::text AS rate,
  published_at AS "publishedAt",expires_at AS "expiresAt",expires_at > statement_timestamp() AS active`;
const latest = `SELECT DISTINCT ON (base_currency,currency) ${fields} FROM npay_app.agent_exchange_rates ORDER BY base_currency,currency,revision DESC`;

// Start from the latest inquiry, including errors. Never revive an older successful observation.
const candidates = `SELECT j.subject AS pair,e.id,r.observation_id,trim_scale(r.rate)::text AS rate,
    least(r.valid_until,e.recorded_at + $2::int * interval '1 second') AS "usableUntil",
    CASE WHEN e.outcome IS DISTINCT FROM 'OBSERVED' THEN coalesce(e.code,'NO_OBSERVATION')
         WHEN r.valid_until IS NULL THEN 'RATE_EXPIRY_UNKNOWN'
         WHEN r.rate IS NULL OR r.rate>1000000 OR r.effective_from>statement_timestamp() THEN 'RATE_UNAVAILABLE'
         WHEN least(r.valid_until,e.recorded_at + $2::int * interval '1 second') <= statement_timestamp() THEN 'RATE_EXPIRED'
         ELSE 'CURRENT' END AS status
  FROM npay_app.finxplor_jobs j
  LEFT JOIN LATERAL (SELECT id,recorded_at,outcome,code FROM npay_app.finxplor_observations
    WHERE account_id=j.account_id AND job_id=j.id ORDER BY recorded_at DESC,id DESC LIMIT 1) e ON true
  LEFT JOIN npay_app.finxplor_rate_observations r ON r.observation_id=e.id AND r.account_id=j.account_id AND r.pair=j.subject
  WHERE j.kind='rate' AND j.account_id=$1`;

export async function rateDirectory(
  db: PoolClient,
  admin: boolean,
  freshness: number,
  baseCurrency = "USD",
) {
  if (baseCurrency !== "USD" && baseCurrency !== "AED")
    throw new HttpException("Unsupported base currency.", 400);
  const { rows } = await db.query(latest);
  if (!admin) return { rates: rows.filter((r) => r.baseCurrency === baseCurrency && r.active) };
  await db.query("SELECT set_config('npay.finxplor_account',$1,true)", [
    sandboxAccount,
  ]);
  const providers = await db.query(candidates, [sandboxAccount, freshness]);
  return {
    pairs: Object.entries(destinations).flatMap(([baseCurrency, currencies]) =>
      currencies.map((currency) => ({
        baseCurrency, currency,
        publication: rows.find((r) => r.baseCurrency === baseCurrency && r.currency === currency) ?? null,
        provider: providers.rows.find((r) => r.pair === baseCurrency + "/" + currency) ?? null,
      }))),
  };
}

export async function lockRate(
  db: PoolClient,
  currency: string,
  shared = false,
  baseCurrency = "USD",
) {
  const fn = shared ? "pg_advisory_xact_lock_shared" : "pg_advisory_xact_lock";
  await db.query("SELECT " + fn + "(hashtextextended($1,0))", [
    "npay:agent-rate:" + baseCurrency + "/" + currency,
  ]);
}

export async function publishRate(
  db: PoolClient,
  actor: string,
  body: unknown,
  freshness: number,
) {
  const invalid = () =>
    new HttpException(
      "Select a currency, rate source and valid publication terms.",
      400,
    );
  if (!body || typeof body !== "object" || Array.isArray(body)) throw invalid();
  const input = body as Record<string, unknown>;
  const { baseCurrency = "USD", currency, source, expectedRevision, requestId } = input;
  const allowed = ["baseCurrency", "currency", "source", "expectedRevision", "requestId"];
  if (
    typeof currency !== "string" ||
    (baseCurrency !== "USD" && baseCurrency !== "AED") ||
    !destinations[baseCurrency].includes(currency) ||
    (baseCurrency === "AED" && source === "PROVIDER") ||
    typeof requestId !== "string" ||
    !uuid.test(requestId) ||
    typeof expectedRevision !== "number" ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    expectedRevision >= 2147483647
  )
    throw invalid();
  let manual: string | null = null,
    observation: string | null = null,
    minutes = 0;
  if (source === "MANUAL" || source === "PROVIDER") {
    allowed.push("minutes");
    if (
      typeof input.minutes !== "number" ||
      !Number.isInteger(input.minutes) ||
      input.minutes < 1 ||
      input.minutes > 1440
    )
      throw invalid();
    minutes = input.minutes;
    if (source === "MANUAL") {
      allowed.push("rate");
      if (
        typeof input.rate !== "string" ||
        !/^(?:0|[1-9]\d{0,6})(?:\.\d{1,18})?$/.test(input.rate) ||
        !/[1-9]/.test(input.rate) ||
        BigInt(input.rate.split(".")[0]) > 1000000n ||
        (input.rate.split(".")[0] === "1000000" &&
          /[1-9]/.test(input.rate.split(".")[1] ?? ""))
      )
        throw invalid();
      manual = input.rate;
    } else {
      allowed.push("observationId");
      if (
        typeof input.observationId !== "string" ||
        !uuid.test(input.observationId)
      )
        throw invalid();
      observation = input.observationId;
    }
  } else if (source !== "WITHDRAWN") throw invalid();
  if (Object.keys(input).some((k) => !allowed.includes(k))) throw invalid();
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        actor,
        baseCurrency === "USD" ? currency : baseCurrency + "/" + currency,
        source,
        expectedRevision,
        manual,
        observation,
        minutes,
      ]),
    )
    .digest();
  await lockRate(db, currency, false, baseCurrency);
  const previous = await db.query(
    `SELECT ${fields},request_digest FROM npay_app.agent_exchange_rates WHERE id=$1`,
    [requestId],
  );
  if (previous.rowCount) {
    const { request_digest, ...result } = previous.rows[0];
    if (!digest.equals(request_digest))
      throw conflict(
        "This publication reference already belongs to another change.",
      );
    return result;
  }
  const current = await db.query(
    "SELECT revision,source FROM npay_app.agent_exchange_rates WHERE base_currency=$2 AND currency=$1 ORDER BY revision DESC LIMIT 1",
    [currency, baseCurrency],
  );
  if ((current.rows[0]?.revision ?? 0) !== expectedRevision)
    throw conflict(
      "Another administrator changed this rate. Refresh and review the latest revision.",
    );
  if (
    source === "WITHDRAWN" &&
    (!current.rowCount || current.rows[0].source === "WITHDRAWN")
  )
    throw conflict("There is no published rate to withdraw.");
  if (source !== "PROVIDER") {
    const {
      rows: [published],
    } = await db.query(
      `INSERT INTO npay_app.agent_exchange_rates
      (id,currency,revision,source,rate,publisher_id,expires_at,request_digest,base_currency)
      VALUES ($1,$2,$3,$4,$5,$6,CASE WHEN $7::integer>0 THEN statement_timestamp()+$7::int*interval '1 minute' END,$8,$9)
      RETURNING ${fields}`,
      [
        requestId,
        currency,
        expectedRevision + 1,
        source,
        manual,
        actor,
        minutes,
        digest,
        baseCurrency,
      ],
    );
    return published;
  }
  await db.query("SELECT set_config('npay.finxplor_account',$1,true)", [
    sandboxAccount,
  ]);
  const result = await db.query(
    `WITH candidate AS (${candidates} AND j.subject='USD/'||$3)
    INSERT INTO npay_app.agent_exchange_rates(id,currency,revision,source,rate,observation_id,publisher_id,expires_at,request_digest)
    SELECT $4,$3,$5,'PROVIDER',c.rate::numeric,c.observation_id,$6,
      least(c."usableUntil",statement_timestamp()+$7::int*interval '1 minute'),$8
    FROM candidate c WHERE c.status='CURRENT' AND c.observation_id=$9::uuid
    RETURNING ${fields}`,
    [
      sandboxAccount,
      freshness,
      currency,
      requestId,
      expectedRevision + 1,
      actor,
      minutes,
      digest,
      observation,
    ],
  );
  if (!result.rowCount)
    throw conflict(
      "A fresh provider observation with a known expiry is required. Refresh provider pricing.",
    );
  return result.rows[0];
}

export async function currentAgentPrice(
  db: PoolClient,
  currency: string,
  minor: string,
  expected?: unknown,
  baseCurrency = "USD",
) {
  const {
    rows: [row],
  } = await db.query(
    `SELECT id,source,rate,revision,"expiresAt",round($2::numeric * rate::numeric)::text AS amount
    FROM (${latest}) prices WHERE "baseCurrency"=$3 AND currency=$1 AND active`,
    [currency, minor, baseCurrency],
  );
  if (baseCurrency === "AED" && !row)
    throw conflict("A current published AED rate is required for this destination.");
  if (expected !== undefined && (row?.id ?? null) !== expected)
    throw conflict(
      "The published rate changed. Refresh the rate and review your estimate.",
    );
  if (row?.amount === "0")
    throw new HttpException(
      "The estimated receiving amount rounds to zero. Choose a larger amount.",
      422,
    );
  return row
    ? {
        id: row.id,
        source: row.source,
        revision: row.revision,
        rate: row.rate,
        expiresAt: row.expiresAt,
        receive: { currency, amountMinor: row.amount },
      }
    : null;
}
