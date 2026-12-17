"use client";

import { useEffect, useState } from "react";
import { LanguageProvider, useLanguage } from "../../features/workspace/language";
import Image from "next/image";
import Link from "next/link";

const staging = process.env.NEXT_PUBLIC_NPAY_STAGING === "true";
const origin = staging ? "http://localhost:4111" : "http://localhost:4110";
const command = staging ? "node backend/scripts/staging/operator.mjs serve" : "npm.cmd run auth:serve";

function OperatorSignIn() {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"checking" | "unreachable" | "wrong-service" | "database">("checking");
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    // A staging operator may need to reopen its private SSM tunnel after an idle period.
    const timeout = setTimeout(() => controller.abort(), 65000);
    async function check() {
      try {
        const res = await fetch(origin + "/ready", {
          signal: controller.signal, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
        });
        if (res.status === 503) {
          if (active) setState("database");
          return;
        }
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!active) return;
        if (data.environment !== (staging ? "staging" : "local")) setState("wrong-service");
        else window.location.replace(origin);
      } catch {
        if (active) setState("unreachable");
      } finally { clearTimeout(timeout); }
    }
    void check();
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [attempt]);
  return <main className="operator-screen"><article className="operator-card" aria-labelledby="member-heading">
    <header className="operator-brand">
      <Image src="/branding/npay-agent-logo.svg" width={120} height={43} alt="Npay" unoptimized />
      <span>{staging ? t("Staging", "البيئة التجريبية") : t("Local", "محلي")}</span>
    </header>
    <h1 id="member-heading">{t("Member sign-in", "دخول الأعضاء")}</h1>
    <p role="status" data-working={state === "checking"}>{state === "checking" ? t("Connecting to the sign-in service on this computer…", "جارٍ الاتصال بخدمة الدخول على هذا الجهاز…")
      : state === "database" ? t("The sign-in service is running, but its database connection is unavailable.", "خدمة الدخول تعمل ولكن اتصال قاعدة البيانات غير متاح.")
      : state === "wrong-service" ? t("The service on this port belongs to another environment.", "الخدمة على هذا المنفذ تابعة لبيئة أخرى.")
      : t("The browser could not confirm the sign-in service is available on this computer.", "تعذر على المتصفح التحقق من توفر خدمة الدخول على هذا الجهاز.")}</p>
    {state !== "checking" && <>
      {state === "database" && <p>{t("Stop the existing sign-in command with Ctrl+C before restarting it.", "أوقف أمر الدخول الحالي باستخدام Ctrl+C قبل إعادة تشغيله.")}</p>}
      <p>{t("Run this command in PowerShell from the Npay folder on this computer. Keep the window open, then retry.", "شغّل هذا الأمر في PowerShell من مجلد Npay على هذا الجهاز. اترك النافذة مفتوحة ثم أعد المحاولة.")}</p>
      <pre dir="ltr">{command}</pre>
      <button type="button" onClick={() => { setState("checking"); setAttempt(n => n + 1); }}>{t("Retry connection", "إعادة محاولة الاتصال")}</button>
      {state === "unreachable" && <p>{t("If the service is already running, open it directly.", "إذا كانت الخدمة تعمل بالفعل، فافتحها مباشرةً.")} <Link prefetch={false} href={origin} rel="noreferrer">{origin}</Link></p>}
    </>}
  </article></main>;
}

export default function Page() {
  return <LanguageProvider><OperatorSignIn /></LanguageProvider>;
}
