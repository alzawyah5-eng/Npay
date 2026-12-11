"use client";
import { NpayLoader } from "../workspace/npay-loader";
import { useLanguage, stamp } from "../workspace/language";
import { useState } from "react";
import { adminRequest } from "../accounts/api";
import { money, type Money } from "./finxplor-money";

type Trial = {
  state: string;
  termsDigest: string;
  feeMinor: string;
  debitMinor: string;
  maxDebitMinor: string;
  currency: string;
  receiveMinor: string;
  rate: string;
  expiresAt: string;
  providerReference: string | null;
  lastCode: string | null;
  actual: {
    fee: Money;
    totalDebit: Money;
    walletDebit: Money;
    receive: Money;
  } | null;
};
export function TrialApproval({ id }: { id: string }) {
  const { t, locale } = useLanguage();
  const [trial, setTrial] = useState<Trial | null>(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  async function update(decision?: "APPROVE" | "DECLINE" | "RECHECK") {
    setBusy(true);
    setNotice("");
    try {
      const url = "finxplor/drafts/" + id + "/trial";
      const result = decision
        ? await adminRequest<Trial>(
            url,
            decision === "RECHECK"
              ? { decision }
              : { decision, termsDigest: trial?.termsDigest },
          )
        : (await adminRequest<{ trial: Trial | null }>(url)).trial;
      setTrial(result);
      if (!result) setNotice("Awaiting agent submission.");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button type="button" disabled={busy} onClick={() => update()}>
        {t("Check transfer status", "التحقق من حالة التحويل")}
      </button>
      {busy && <NpayLoader compact label={t("Checking transfer…", "جارٍ التحقق من التحويل…")} />}
      {notice && <p role="status">{notice}</p>}
      {trial && (
        <>
          <dl>
            <dt>Transfer status</dt>
            <dd>{trial.state}</dd>
            <dt>Fee / total USD debit / authorized maximum</dt>
            <dd>
              {[trial.feeMinor, trial.debitMinor, trial.maxDebitMinor]
                .map((amountMinor) => money({ currency: "USD", amountMinor }))
                .join(" / ")}
            </dd>
            <dt>Recipient gets</dt>
            <dd>
              {money({
                currency: trial.currency,
                amountMinor: trial.receiveMinor,
              })}
            </dd>
            <dt>Firm rate / valid until</dt>
            <dd>
              {trial.rate} ·{" "}
              {stamp(trial.expiresAt, locale) + " · " + t("Dubai", "دبي")}
            </dd>
            {trial.providerReference && (
              <>
                <dt>Provider reference</dt>
                <dd>{trial.providerReference}</dd>
              </>
            )}
            {trial.lastCode && (
              <>
                <dt>Latest check</dt>
                <dd>{trial.lastCode}</dd>
              </>
            )}
            {trial.actual && (
              <>
                <dt>
                  Reported fee / transfer total / wallet debit / recipient
                  amount
                </dt>
                <dd>
                  {[
                    trial.actual.fee,
                    trial.actual.totalDebit,
                    trial.actual.walletDebit,
                    trial.actual.receive,
                  ]
                    .map(money)
                    .join(" / ")}
                </dd>
              </>
            )}
          </dl>
          {trial.state === "AWAITING_CHECKER" && (
            <>
              <button disabled={busy} onClick={() => update("APPROVE")}>
                {t("Approve and reserve", "موافقة وحجز")}
              </button>{" "}
              <button disabled={busy} onClick={() => update("DECLINE")}>
                {t("Decline transfer", "رفض التحويل")}
              </button>
            </>
          )}
          {trial.state === "MANUAL_REVIEW" && (
            <button disabled={busy} onClick={() => update("RECHECK")}>
              {t("Recheck original transfer", "إعادة فحص التحويل الأصلي")}
            </button>
          )}
        </>
      )}
    </div>
  );
}
