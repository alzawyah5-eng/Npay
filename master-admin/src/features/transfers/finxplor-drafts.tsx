"use client";
import { NpayLoader } from "../workspace/npay-loader";
import { useLanguage, stamp } from "../workspace/language";
import Link from "next/link";
import { useEffect, useState } from "react";
import { adminRequest } from "../accounts/api";

import { money, type Money } from "./finxplor-money";
import { TrialApproval } from "./trial-approval";
type Decision = "REVIEWED" | "DECLINED";
type Draft = {
  id: string;
  source: Money;
  receive: Money;
  institution: string;
  branch: string;
  deliveryMethod: string;
  exchangeRate: string;
  observedAt: string;
  senderFixture: string | null;
  recipientFixture: string | null;
  review: Decision | null;
};
const path = "finxplor/drafts";
export function FinxplorDrafts() {
  const { t, locale } = useLanguage();
  const [drafts, setDrafts] = useState<Draft[]>([]),
    [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  const [version, refresh] = useState(0);
  useEffect(() => {
    let current = true;
    setBusy(true);
    setError("");
    adminRequest<{ drafts: Draft[] }>(path)
      .then((data) => {
        if (current) setDrafts(data.drafts);
      })
      .catch(() => {
        if (current) setError("Could not load sandbox drafts.");
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [version]);
  async function decide(id: string, decision: Decision) {
    setBusy(true);
    setError("");
    try {
      const draft = await adminRequest<Draft>(path + "/" + id + "/review", {
        decision,
      });
      setDrafts((rows) => rows.map((row) => (row.id === id ? draft : row)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section aria-label="Finxplor sandbox transfer drafts">
        <h2>{t("Sandbox transfer drafts", "مسودات التحويل التجريبية")}</h2>
        <button
          type="button"
          className="quiet"
          disabled={busy}
          onClick={() => refresh((v) => v + 1)}
        >
          {t("Refresh drafts", "تحديث المسودات")}
        </button>
        {busy && <NpayLoader compact label={t("Loading drafts…", "جارٍ تحميل المسودات…")} />}
        {error && <p role="alert">{error}</p>}
        {!busy && !error && !drafts.length && (
          <p>{t("No Finxplor drafts yet.", "لا توجد مسودات Finxplor بعد.")}</p>
        )}
        {drafts.map((row) => (
          <details key={row.id}>
            <summary>
              {money(row.source)} → {money(row.receive)} · {row.deliveryMethod}{" "}
              · {row.review?.toLowerCase() ?? "awaiting review"}
            </summary>
            <dl>
              <dt>Npay reference</dt>
              <dd>{row.id}</dd>
              <dt>Institution</dt>
              <dd>
                {[row.institution, row.branch].filter(Boolean).join(" · ")}
              </dd>
              <dt>Exchange rate</dt>
              <dd>
                1 USD = {row.exchangeRate} {row.receive.currency}
              </dd>
              <dt>Quoted</dt>
              <dd>
                {stamp(row.observedAt, locale) + " · " + t("Dubai", "دبي")}
              </dd>
              {row.senderFixture && (
                <>
                  <dt>Sandbox sender</dt>
                  <dd>{row.senderFixture}</dd>
                  <dt>Sandbox recipient</dt>
                  <dd>{row.recipientFixture}</dd>
                </>
              )}
            </dl>
            <p>This draft records the original indicative price.</p>
            {row.senderFixture && (
              <Link
                prefetch={false}
                href={"/v1/admin/finxplor/drafts/" + row.id + "/binding"}
                download
              >
                Download qualification details
              </Link>
            )}
            <TrialApproval id={row.id} />
            {!row.review && (
              <>
                <button
                  disabled={busy}
                  onClick={() => decide(row.id, "REVIEWED")}
                >
                  {t("Mark reviewed", "تسجيل المراجعة")}
                </button>{" "}
                <button
                  disabled={busy}
                  onClick={() => decide(row.id, "DECLINED")}
                >
                  {t("Decline draft", "رفض المسودة")}
                </button>
              </>
            )}
          </details>
        ))}
      </section>
    </>
  );
}
