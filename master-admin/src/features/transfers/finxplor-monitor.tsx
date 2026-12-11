"use client";
import { stamp } from "../workspace/language";
import { TrialApproval } from "./trial-approval";

type Money = { currency: string; amountMinor: string };
type Wallet = {
  balance: Money;
  available: Money;
  status: string;
  holdCount: number;
  limits: { daily: Money; monthly: Money; perTransaction: Money | null };
  current: { minute: string; hour: string; day: string };
};
type Rate = {
  currencyPair: string;
  exchangeRate: string;
  masterBuy: string;
  masterSell: string;
  margin: string;
  effectiveFrom: string;
  validUntil: string | null;
};
type Permissions = {
  currencies: string[];
  permittedCurrencies: string[];
  permittedCountries: string[];
  eligiblePairs: string[];
};
type Route = {
  currency: string;
  deliveryMethod: string;
  label: string;
  optionId: string;
  eligible: boolean;
};
type History = {
  page: number;
  total: number;
  lastPage: boolean;
  references?: { id: string; status: string | null }[];
};
type Job = {
  kind: string;
  subject: string;
  code: string | null;
  outcome: string | null;
  paused: boolean;
  last_success: string | null;
  details: unknown;
  last_success_details?: unknown;
};
type Audit = { kind: string; code: string; recorded_at: string };
type ObservedTransfer = {
  reference: string;
  last_reported_status: string | null;
  last_seen: string;
  contradictory: boolean;
};
export type Monitor = {
  environment: "sandbox";
  executionEnabled: boolean;
  jobs: Job[];
  audit: Audit[];
  transfers?: ObservedTransfer[];
  openTrials?: { id: string; state: string; lastCode: string | null }[];
};
function money(value: Money | null) {
  if (!value) return "Unavailable";
  const negative = value.amountMinor.startsWith("-");
  const digits = value.amountMinor.replace(/^-/, "").padStart(3, "0");
  return (
    value.currency +
    " " +
    (negative ? "-" : "") +
    digits.slice(0, -2) +
    "." +
    digits.slice(-2)
  );
}
function timestamp(value: string | null) {
  return value ? stamp(value) + " · Dubai" : "No successful read";
}
function details<T>(job: Job | undefined): T | undefined {
  if (!job?.outcome) return undefined;
  return (job.outcome === "ERROR" ? job.last_success_details : job.details) as
    | T
    | undefined;
}
export function FinxplorMonitor({
  data,
  error,
  refresh,
}: {
  data: Monitor | null;
  error: boolean;
  refresh: () => void;
}) {
  const jobs = data?.jobs ?? [];
  const job = (kind: string) => jobs.find((j) => j.kind === kind);
  const wallet = details<Wallet>(job("wallet"));
  const rights = details<Permissions>(job("currencies"));
  const routes = details<{ options: Route[] }>(job("routes"));
  const history = details<History>(job("history"));
  return (
    <section aria-label="Finxplor monitoring">
      <h2>Finxplor sandbox monitoring</h2>
      {data && (
        <p>
          {data.executionEnabled
            ? "Qualified sandbox transfers enabled."
            : "External transfers disabled."}
        </p>
      )}
      <button type="button" className="quiet" onClick={refresh}>
        Refresh monitoring
      </button>
      {error && (
        <p role="alert">
          Could not refresh monitoring. Check the time of the last successful
          read below.
        </p>
      )}
      {data && (
        <>
          {Boolean(data.openTrials?.length) && (
            <>
              <h3>Transfers requiring approval or settlement</h3>
              {data.openTrials?.map((order) => (
                <details key={order.id}>
                  <summary>
                    {order.id} · {order.state}
                    {order.lastCode ? " · " + order.lastCode : ""}
                  </summary>
                  <TrialApproval id={order.id} />
                </details>
              ))}
            </>
          )}
          {wallet && (
            <>
              <h3>Provider wallet</h3>
              <dl>
                <dt>Balance</dt>
                <dd>{money(wallet.balance)}</dd>
                <dt>Available</dt>
                <dd>{money(wallet.available)}</dd>
                <dt>Status</dt>
                <dd>{wallet.status}</dd>
                <dt>Holds reported</dt>
                <dd>{wallet.holdCount}</dd>
                <dt>Per transaction limit</dt>
                <dd>{money(wallet.limits.perTransaction)}</dd>
                <dt>Daily limit</dt>
                <dd>{money(wallet.limits.daily)}</dd>
                <dt>Monthly limit</dt>
                <dd>{money(wallet.limits.monthly)}</dd>
                <dt>Transfer usage (minute / hour / day)</dt>
                <dd>
                  {[
                    wallet.current.minute,
                    wallet.current.hour,
                    wallet.current.day,
                  ].join(" / ")}
                </dd>
              </dl>
            </>
          )}
          {rights && (
            <details>
              <summary>Currencies and permissions</summary>
              <dl>
                <dt>Listed currencies</dt>
                <dd>{rights.currencies.join(", ")}</dd>
                <dt>Permitted currencies</dt>
                <dd>{rights.permittedCurrencies.join(", ")}</dd>
                <dt>Permitted countries</dt>
                <dd>{rights.permittedCountries.join(", ")}</dd>
                <dt>Pairs matching currency permissions</dt>
                <dd>{rights.eligiblePairs.join(", ")}</dd>
              </dl>
            </details>
          )}
          {routes && (
            <details>
              <summary>Payout routes ({routes.options.length})</summary>
              <ul>
                {routes.options.map((r) => (
                  <li key={r.optionId}>
                    {[
                      r.currency,
                      r.deliveryMethod,
                      r.label,
                      r.eligible
                        ? "Eligible for indicative quotes"
                        : "Destination permission unverified",
                    ].join(" · ")}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {jobs.some((j) => j.kind === "rate") && (
            <details>
              <summary>Exchange rates</summary>
              <ul>
                {jobs
                  .filter((j) => j.kind === "rate")
                  .map((j) => {
                    const rate = details<Rate>(j);
                    return (
                      <li key={j.subject}>
                        {j.subject} · {j.code ?? "Awaiting read"}
                        {rate && (
                          <dl>
                            <dt>Indicative rate</dt>
                            <dd>{rate.exchangeRate}</dd>
                            <dt>Master buy / sell</dt>
                            <dd>
                              {rate.masterBuy} / {rate.masterSell}
                            </dd>
                            <dt>Provider margin</dt>
                            <dd>{rate.margin}</dd>
                            <dt>Effective from</dt>
                            <dd>{timestamp(rate.effectiveFrom)}</dd>
                            <dt>Provider expiry</dt>
                            <dd>
                              {rate.validUntil
                                ? timestamp(rate.validUntil)
                                : "Unspecified"}
                            </dd>
                          </dl>
                        )}
                      </li>
                    );
                  })}
              </ul>
            </details>
          )}
          {history && (
            <details>
              <summary>Provider transfer history ({history.total})</summary>
              <p>
                Page {history.page}. Fees, total debits and settlement evidence
                are unverified.
              </p>
              <ul>
                {data.transfers?.map((r) => (
                  <li key={r.reference}>
                    {r.reference} ·{" "}
                    {r.last_reported_status ?? "Status unavailable"} ·{" "}
                    {timestamp(r.last_seen)}
                    {r.contradictory && (
                      <strong>
                        {" "}
                        · Conflicting provider statuses require review
                      </strong>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <h3>Synchronization</h3>
          {jobs.length === 0 ? (
            <p>Awaiting the first sandbox synchronization.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Inquiry</th>
                  <th>Last success</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.kind + j.subject}>
                    <td>{[j.kind, j.subject].filter(Boolean).join(" ")}</td>
                    <td>{timestamp(j.last_success)}</td>
                    <td>
                      {j.code ?? "Awaiting read"}
                      {j.paused ? " · Paused" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <details>
            <summary>Recent audit events ({data.audit.length})</summary>
            <ul>
              {data.audit.map((event, i) => (
                <li key={i}>
                  {timestamp(event.recorded_at)} · {event.kind} · {event.code}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
