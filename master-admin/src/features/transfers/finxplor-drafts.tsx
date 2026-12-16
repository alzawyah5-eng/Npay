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
  customerId?: string | null;
  recipientRecorded?: boolean;
  agentPrice?: { receive: Money; rate: string } | null;
  simulation?: {stage:string;expiresAt:string;consentAt:string|null;evidenceAt:string|null;confirmedAt:string|null;fee:Money;total:Money} | null;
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
function RecipientSummary({ id }: { id: string }) {
  const {t}=useLanguage();
  const [details,setDetails]=useState<{legalName:string;maskedReference:string;purpose:string}>();
  const [failed,setFailed]=useState(false);
  return details ? <dl>
    <dt>{t("Recipient","المستفيد")}</dt><dd>{details.legalName} · {details.maskedReference}</dd>
    <dt>{t("Transfer purpose","غرض التحويل")}</dt><dd>{details.purpose}</dd>
  </dl> : <>
    <button type="button" onClick={async()=>{
      try { setDetails(await adminRequest(path+"/"+id+"/recipient"));setFailed(false); }
      catch { setFailed(true); }
    }}>{t("View recipient","عرض المستفيد")}</button>
    {failed && <p role="alert">{t("Could not load recipient details.","تعذر تحميل بيانات المستفيد.")}</p>}
  </>;
}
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
              {money(row.source)} → {money(row.agentPrice?.receive ?? row.receive)} · {row.deliveryMethod}{" "}
              · {row.review?.toLowerCase() ?? "awaiting review"}
              {row.simulation && <> · {row.simulation.confirmedAt?t("Simulation complete","اكتملت المحاكاة"):row.simulation.evidenceAt?t("Awaiting confirmation","بانتظار التأكيد"):row.simulation.consentAt?t("Awaiting payment simulation","بانتظار محاكاة الدفع"):t("Awaiting simulated consent","بانتظار محاكاة الموافقة")}</>}
            </summary>
            <dl>
              <dt>Npay reference</dt>
              <dd>{row.id}</dd>
              {row.customerId && <><dt>{t("Customer reference", "مرجع العميل")}</dt><dd>{row.customerId.slice(-8)}</dd></>}
              {row.recipientRecorded && <><dt>{t("Recipient instruction", "تعليمات المستفيد")}</dt><dd>{t("Recorded for review", "مسجلة للمراجعة")}</dd></>}
              <dt>Institution</dt>
              <dd>
                {[row.institution, row.branch].filter(Boolean).join(" · ")}
              </dd>
              <dt>Exchange rate</dt>
              <dd>
                1 {row.source.currency} = {row.agentPrice?.rate ?? row.exchangeRate} {row.receive.currency}
              </dd>
              <dt>Quoted</dt>
              <dd>
                {stamp(row.observedAt, locale) + " · " + t("Dubai", "دبي")}
              </dd>
              {row.simulation && <>
                <dt>{t("Simulation quote expiry","انتهاء عرض المحاكاة")}</dt><dd>{stamp(row.simulation.expiresAt,locale)}</dd>
                <dt>{t("Simulated fee / total","الرسوم التجريبية / الإجمالي")}</dt><dd>{money(row.simulation.fee)} / {money(row.simulation.total)}</dd>
                {[[t("Simulated consent","محاكاة الموافقة"),row.simulation.consentAt],
                  [t("Simulated payment evidence","محاكاة إثبات الدفع"),row.simulation.evidenceAt],
                  [t("Simulation confirmed","تأكيد المحاكاة"),row.simulation.confirmedAt]].map(([label,time])=>
                    <div key={label}><dt>{label}</dt><dd>{time?stamp(time,locale):t("Pending","قيد الانتظار")}</dd></div>)}
              </>}
              {row.senderFixture && (
                <>
                  <dt>Sandbox sender</dt>
                  <dd>{row.senderFixture}</dd>
                  <dt>Sandbox recipient</dt>
                  <dd>{row.recipientFixture}</dd>
                </>
              )}
            </dl>
            {row.recipientRecorded && <RecipientSummary id={row.id}/>}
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
            {!row.customerId && <TrialApproval id={row.id} />}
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
