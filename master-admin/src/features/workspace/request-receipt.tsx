"use client";
import { NpayLoader } from "./npay-loader";
import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { useLanguage } from "./language";
import { PdfReceipt } from "./pdf-receipt";
import { Icon } from "./ui";

type Props = {
  id: string; digest?: string | null; closed: boolean; confirm: boolean;
  reviewed: string | null; onReview: (value: string | null) => void;
};
type Receipt = { file: Blob; url: string; extension: string };
const extensions: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

export function RequestReceipt(props: Props) {
  const { t } = useLanguage();
  if (props.digest) return <ReceiptViewer key={props.id + props.digest} {...props} digest={props.digest} />;
  return <section className="request-receipt">
    <h3>{t("Agent’s payment receipt", "إيصال دفع الوكيل")}</h3>
    <p>{props.closed ? t("No receipt was recorded for this request.", "لم يُسجّل إيصال لهذا الطلب.") :
      t("Waiting for the agent. In the mobile app, open Wallet top-up → Requests needing a receipt and attach the bank transfer receipt or deposit slip to this request.",
        "بانتظار الوكيل. افتح شحن المحفظة في التطبيق ثم الطلبات التي تحتاج إلى إيصال وأرفق إيصال التحويل أو الإيداع بهذا الطلب.")}</p>
  </section>;
}

function ReceiptViewer({ id, digest, confirm, reviewed, onReview }: Props & { digest: string }) {
  const { t } = useLanguage();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const show = useCallback(() => setReady(true), []);
  const fail = useCallback(() => { setFailed(true); setReady(false); onReview(null); }, [onReview]);

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    async function load() {
      const response = await fetch("/v1/admin/workspace/topups/" + id + "/receipt", {
        credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal,
      });
      if (!response.ok || response.headers.get("X-Receipt-SHA256") !== digest) throw Error();
      const file = await response.blob();
      const extension = extensions[file.type];
      if (!extension || !file.size || file.size > 2097152) throw Error();
      const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
      if (Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("") !== digest) throw Error();
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(file);
      setReceipt({ file, url, extension });
    }
    void load().catch(() => { if (!controller.signal.aborted) fail(); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [id, digest, attempt, fail]);

  return <section className="request-receipt">
    <div className="receipt-heading">
      <h3>{t("Agent’s payment receipt", "إيصال دفع الوكيل")}</h3>
      {receipt && <button type="button" className="receipt-download" aria-label={t("Download receipt", "تنزيل الإيصال")}
        onClick={() => {
          const link = document.createElement("a");
          link.href = receipt.url;
          link.download = `top-up-${id}.${receipt.extension}`;
          link.click();
        }}><Icon name="download" size={14} />{t("Download", "تنزيل")}</button>}
    </div>
    {failed ? <div>
      <p role="alert">{t("The receipt preview is unavailable.", "تعذّرت معاينة الإيصال.")}</p>
      <button type="button" onClick={() => { setReceipt(null); setFailed(false); setAttempt(n => n + 1); }}>
        {t("Retry preview", "إعادة المعاينة")}
      </button>
    </div> : receipt ? receipt.extension === "pdf"
      ? <PdfReceipt file={receipt.file} onReady={show} onError={fail} />
      : <div className="receipt-sheet"><Image src={receipt.url} alt={t("Agent’s payment receipt", "إيصال دفع الوكيل")}
          width={800} height={1000} unoptimized loading="eager" onLoad={show} onError={fail} /></div>
      : <small role="status">{<NpayLoader compact label={t("Loading receipt…", "جارٍ تحميل الإيصال…")} />}</small>}
    {confirm && <label className="evidence-check"><input type="checkbox" disabled={!ready} checked={ready && reviewed === digest}
      onChange={e => onReview(e.target.checked ? digest : null)} />
      {t("I checked the receipt’s amount, date and payment reference.", "راجعت المبلغ والتاريخ ومرجع الدفع في الإيصال.")}</label>}
  </section>;
}
