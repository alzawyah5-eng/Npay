"use client";
import { NpayLoader } from "./npay-loader";

import { useEffect, useState } from "react";
import { adminRequest } from "../accounts/api";
import { stamp, useLanguage } from "./language";
import { amount } from "./model";
import { DataList } from "./ui";

type Evidence = {
  requestId: string;
  version: number;
  treasuryMinor: string | null;
  shortfallMinor: string | null;
  backingStatus: "CURRENT" | "STALE" | "FUTURE" | "MISSING" | "UNRECONCILED" | "HOLD" | "USED_AT_POSTING";
  snapshot: {id: string; asOf: string; expiresAt: string; availableMinor: string; source: string; sha256: string} | null;
  recentFunding: {id: string; verifiedAt: string; amountMinor: string; source: string; sha256: string; issuanceJournalId: string | null}[];
};

export function FundingEvidence({ id, version, posting, busy, reviewed, onReview }: {
  id: string; version: number; posting: boolean; busy: boolean;
  reviewed: string | null; onReview: (id: string | null) => void;
}) {
  const { t, locale } = useLanguage();
  const [data, setData] = useState<Evidence | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    adminRequest<Evidence>("workspace/topups/" + id + "/evidence", undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [id, revision]);
  useEffect(() => {
    if (data?.backingStatus !== "CURRENT" || !data.snapshot) return;
    const timer = window.setTimeout(() => {
      setExpired(true);
      onReview(null);
    }, Math.max(0, Date.parse(data.snapshot.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [data, onReview]);
  function refresh() {
    onReview(null);
    setData(null);
    setError("");
    setExpired(false);
    setRevision(n => n + 1);
  }
  const status = expired ? "STALE" : data?.backingStatus;
  const statusLabel = {
    CURRENT: t("Current and reconciled", "حديث ومطابق"),
    STALE: t("Expired. Treasury needs a new provider balance observation.", "انتهت الصلاحية. تحتاج الخزينة إلى رصد حديث لرصيد المزود."),
    MISSING: t("No backing snapshot recorded.", "لا يوجد سجل لرصيد التغطية."),
    FUTURE: t("The observation is dated in the future. Treasury must check its timestamp.", "وقت الرصد في المستقبل. يجب التحقق منه."),
    UNRECONCILED: t("The provider balance does not cover or reconcile with ledger commitments.", "رصيد المزود لا يغطي التزامات السجل أو لا يطابقها."),
    HOLD: t("Posting is on hold pending reconciliation.", "الترحيل معلق لحين التسوية."),
    USED_AT_POSTING: t("Recorded on the posted journal", "مسجل في قيد الترحيل"),
  };
  const snapshot = data?.snapshot;
  const canReview = posting && data?.requestId === id && data.version === version &&
    status === "CURRENT" && data.shortfallMinor === "0" && !!snapshot;
  const source = (code: string) => ["MOCK_LOCAL","ROLLBACK_FIXTURE"].includes(code)
    ? t("Synthetic fixture", "بيانات اختبار") + " (" + code + ")" : code;
  return (
    <section className="funding-evidence" aria-label={t("Funding evidence", "إثبات التمويل")}>
      <div className="cardhead">
        <h3>{t("Funding evidence", "إثبات التمويل")}</h3>
        <button type="button" onClick={refresh} disabled={busy || (!data && !error)}>
          {t("Refresh evidence", "تحديث الإثبات")}
        </button>
      </div>
      <p>{t("Treasury checks cleared AED funding against the company bank or provider statement. The provider balance observation must be less than five minutes old when posting.",
        "تتحقق الخزينة من التمويل المقيد بالدرهم بمطابقته مع كشف حساب الشركة البنكي أو كشف المزود. يجب أن يكون رصد رصيد المزود خلال الدقائق الخمس السابقة للترحيل.")}</p>
      {!data && (error ? <p role="alert">{error}</p> : <p role="status">{<NpayLoader compact label={t("Loading evidence…", "جارٍ تحميل الإثبات…")} />}</p>)}
      {data && <>
        <DataList items={[
          [t("Treasury available now", "المتاح في الخزينة الآن"), data.treasuryMinor === null ? t("Unavailable", "غير متاح") : amount(data.treasuryMinor)],
          ...(posting && data.shortfallMinor !== null ? [[t("Additional capacity needed", "التمويل الإضافي المطلوب"), amount(data.shortfallMinor)] as [string, string]] : []),
          [t("Provider balance check", "التحقق من رصيد المزود"), status && statusLabel[status]],
          ...(snapshot ? [
            [t("Observed balance", "الرصيد المرصود"), amount(snapshot.availableMinor)],
            [t("Observed · Dubai", "وقت الرصد · دبي"), stamp(snapshot.asOf, locale)],
            [t("Balance source", "مصدر الرصيد"), source(snapshot.source)],
          ] as [string,string][] : []),
        ]}/>
        {posting && data.shortfallMinor !== null && data.shortfallMinor !== "0" &&
          <p>{t("Treasury must verify a cleared funding credit and issue enough AED capacity before this allocation can post.",
            "يجب على الخزينة التحقق من تمويل مقيد وإصدار رصيد كافٍ بالدرهم قبل ترحيل التخصيص.")}</p>}
        {snapshot && <details><summary>{t("Snapshot reference and fingerprint", "مرجع سجل الرصيد وبصمته")}</summary>
          <DataList items={[[t("Snapshot", "سجل الرصيد"), snapshot.id], ["SHA-256", snapshot.sha256]]}/>
        </details>}
        <details><summary>{t("Recent treasury funding records", "سجلات تمويل الخزينة الأخيرة")} ({data.recentFunding.length})</summary>
          {data.recentFunding.length === 0 && <p>{t("No verified funding records found.", "لا توجد سجلات تمويل موثقة.")}</p>}
          {data.recentFunding.map(f => <DataList key={f.id} items={[
            [t("Funding reference", "مرجع التمويل"), f.id],
            [t("Verified amount", "المبلغ الموثق"), amount(f.amountMinor)],
            [t("Verified · Dubai", "وقت التحقق · دبي"), stamp(f.verifiedAt, locale)],
            [t("Source", "المصدر"), source(f.source)], ["SHA-256", f.sha256],
            [t("Treasury credit journal", "قيد تمويل الخزينة"), f.issuanceJournalId ?? t("No credit posted", "لم يُرحّل تمويل")],
          ]}/>)}
        </details>
        {data.version !== version && <p role="alert">{t("This request changed. Close the review and refresh the register.", "تغيّر الطلب. أغلق المراجعة وحدّث سجل الطلبات.")}</p>}
        {canReview && <label className="evidence-check"><input type="checkbox" disabled={busy}
          checked={reviewed === snapshot.id} onChange={e => onReview(e.target.checked ? snapshot.id : null)}/>
          {t("I reviewed the funding evidence for this allocation.", "راجعت إثبات التمويل لهذا التخصيص.")}</label>}
      </>}
    </section>
  );
}
