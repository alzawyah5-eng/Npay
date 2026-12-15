"use client";
import { clearAgentDraft } from "../agents/onboarding-draft";
import { NpayLoader } from "./npay-loader";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { type Account, adminRequest } from "../accounts/api";
import { LanguageProvider, useLanguage } from "./language";
import { Brand, Icon, SectionLoading } from "./ui";
const Workspace = dynamic(
  () => import("./workspace-shell").then((m) => m.Workspace),
  { loading: SectionLoading },
);

function Login({
  login,
  loading,
  initialError,
}: {
  login: (actor: Account) => void;
  loading: boolean;
  initialError: string;
}) {
  const { t, toggle, locale } = useLanguage(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [visible, show] = useState(false);
  return (
    <main className="signin">
      <section className="signin-art">
        <div className="login-brand">
          <Brand />
          <span>{t("Master admin", "المسؤول الرئيسي")}</span>
        </div>
        <div className="signin-caption">
          <h1>{t("Operations workspace", "مساحة العمليات")}</h1>
          <p>
            {t(
              "Manage your agents, review transfers and reconcile activity in one place.",
              "أدر وكلاءك وراجع التحويلات وطابق العمليات من مكان واحد.",
            )}
          </p>
        </div>
        <div className="engraving" aria-hidden="true" />
      </section>
      <section className="signin-body">
        <div className="signin-tools">
          <button onClick={toggle}>
            <Icon name="globe" />
            {locale === "en" ? "العربية" : "English"}
          </button>
        </div>
        <div className="login-form">
          <span className="login-icon">
            <Icon name="staff" size={26} />
          </span>
          <h2>{t("Admin sign in", "تسجيل دخول المسؤول")}</h2>
          <p>
            {t(
              "Use your Npay administrator account.",
              "استخدم حساب مسؤول Npay.",
            )}
          </p>
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const f = new FormData(e.currentTarget);
              wait(true);
              fail("");
              try {
                const result = await adminRequest<{ principal: Account }>(
                  "login",
                  { email: f.get("email"), password: f.get("password") },
                );
                if (result.principal.role !== "admin")
                  throw Error(t("Access denied.", "تم رفض الوصول."));
                login(result.principal);
              } catch (err) {
                fail((err as Error).message);
              } finally {
                wait(false);
              }
            }}
          >
            <label>
              {t("Email", "البريد الإلكتروني")}
              <input
                required
                name="email"
                type="email"
                autoComplete="username"
                dir="auto"
                placeholder="name@company.com"
              />
            </label>
            <label>
              {t("Password", "كلمة المرور")}
              <span className="password">
                <input
                  required
                  name="password"
                  type={visible ? "text" : "password"}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={
                    visible
                      ? t("Hide password", "إخفاء كلمة المرور")
                      : t("Show password", "إظهار كلمة المرور")
                  }
                  onClick={() => show(!visible)}
                >
                  <Icon name="eye" />
                </button>
              </span>
            </label>
            {(error || initialError) && (
              <p className="error" role="alert">
                {error || initialError}
              </p>
            )}
            <button className="primary" disabled={loading || busy}>
              {busy
                ? <NpayLoader compact label={t("Signing in…", "جارٍ تسجيل الدخول…")} />
                : t("Sign in", "تسجيل الدخول")}
              <Icon name="arrow" />
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
function Dashboard() {
  const [actor, setActor] = useState<Account | null>(null),
    [loading, wait] = useState(true),
    [error, fail] = useState("");
  useEffect(() => {
    const c = new AbortController();
    adminRequest<Account>("me", undefined, c.signal)
      .then((a) => {
        if (!c.signal.aborted && a.role === "admin") setActor(a);
      })
      .catch((e) => {
        if (c.signal.aborted) return;
        if (e.status === 401) clearAgentDraft();
        else fail(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) wait(false);
      });
    function expired() {
      clearAgentDraft();
      setActor(null);
      fail("Your session expired. Sign in again.");
    }
    window.addEventListener("npay:session-expired", expired);
    return () => {
      c.abort();
      window.removeEventListener("npay:session-expired", expired);
    };
  }, []);
  if (loading) return <main className="npay-startup"><SectionLoading /></main>;
  if (!actor)
    return (
      <Login
        login={(a) => {
          clearAgentDraft();
          fail("");
          setActor(a);
        }}
        loading={loading}
        initialError={error}
      />
    );
  return (
    <Workspace
      key={actor.id}
      sample={false}
      actor={actor}
      exit={async () => {
        await adminRequest("logout", {});
        clearAgentDraft();
        setActor(null);
        fail("");
        history.replaceState(null, "", location.pathname);
      }}
    />
  );
}
export function AdminDashboard() {
  return (
    <LanguageProvider>
      <Dashboard />
    </LanguageProvider>
  );
}
