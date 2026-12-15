"use client";
import { NpayLoader } from "./npay-loader";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { type Account } from "../accounts/api";

import { useLanguage, stamp } from "./language";
import { Brand, Icon, Badge, Modal, SectionLoading } from "./ui";
import { readSection, sections, type Section } from "./model";
import { initialSample, operator, sampleDay } from "./sample";

import { ConnectedSection, useConnected } from "./connected";
import { warmRegister } from "./operational-register";
import { type AgentDraft, clearAgentDraft, loadAgentDraft, newAgentDraft, saveAgentDraft } from "../agents/onboarding-draft";
import { Overview } from "./overview";

const SampleSection = dynamic(
  () => import("./sample-sections").then((m) => m.SampleSection),
  { loading: SectionLoading },
);
const OnboardingForm = dynamic(
  () => import("../agents/onboarding-form").then((m) => m.OnboardingForm),
  { loading: SectionLoading },
);

export function Workspace({
  actor,
  sample,
  exit,
}: {
  actor: Account | null;
  sample: boolean;
  exit: () => Promise<void>;
}) {
  const { t, toggle, locale } = useLanguage();
  const [page, setPage] = useState<Section>(() => typeof window === "undefined" ? "overview" : readSection()),
    [menu, setMenu] = useState(false),
    [draft, openDraft] = useState<AgentDraft | null>(() => actor && !sample ? loadAgentDraft(actor.id) : null),
    [s, set] = useState(initialSample),
    [error, fail] = useState(""),
    [leaving, leave] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null),
    data = useConnected(!sample, page);
  useEffect(() => {
    const sync = () => {
      setPage(readSection());
      setMenu(false);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function addAgent() {
    if (!actor) return;
    const next = newAgentDraft();
    saveAgentDraft(actor.id, next);
    openDraft(next);
  }
  function dismissAgent() {
    clearAgentDraft();
    openDraft(null);
  }
  function go(id: Section) {
    location.hash = id;
    setPage(id);
    setMenu(false);
    requestAnimationFrame(() => heading.current?.focus());
    window.scrollTo({ top: 0 });
  }
  const active = sections.find((r) => r[0] === page)!,
    name = sample ? operator : actor!.name;
  const groups = [
    [t("Workspace", "مساحة العمل"), sections.slice(0, 1)],
    [t("Operations", "العمليات"), sections.slice(1, 8)],
    [t("Management", "الإدارة"), sections.slice(8)],
  ] as const;
  function nav() {
    return (
      <>
        <div className="brand-wrap">
          <Brand />
          <span>{t("Master admin", "المسؤول الرئيسي")}</span>
        </div>
        <nav aria-label={t("Main navigation", "التنقل الرئيسي")}>
          {groups.map(([group, list]) => (
            <div className="nav-group" key={list[0][0]}>
              <span>{group}</span>
              {list.map(([id, en, ar]) => (
                <Link
                  href={"#" + id}
                  prefetch={false}
                  onPointerEnter={sample ? undefined : () => warmRegister(id)}
                  onFocus={sample ? undefined : () => warmRegister(id)}
                  key={id}
                  aria-current={id === page ? "page" : undefined}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
                      return;
                    e.preventDefault();
                    go(id);
                  }}
                >
                  <Icon name={id} />
                  <span>{t(en, ar)}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="nav-user">
          <span className="avatar">{name.slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>{name}</strong>
            <small>
              {sample
                ? t("Sample operator", "مشغّل تجريبي")
                : t("Master administrator", "المسؤول الرئيسي")}
            </small>
          </div>
          <button
            disabled={leaving}
            title={
              sample
                ? t("Exit sample", "مغادرة العينة")
                : t("Sign out", "تسجيل الخروج")
            }
            aria-label={
              sample
                ? t("Exit sample", "مغادرة العينة")
                : t("Sign out", "تسجيل الخروج")
            }
            className="icon-btn"
            onClick={async () => {
              leave(true);
              try {
                await exit();
              } catch (e) {
                fail((e as Error).message);
                leave(false);
              }
            }}
          >
            <Icon name="logout" />
          </button>
        </div>
      </>
    );
  }
  const view = sample
    ? {
        transfers: s.transfers,
        agentCount: s.agents.length,
        providerAvailable: null,
        observedAt: null,
        alertCount: null,
      }
    : data.overview;
  return (
    <div className="shell">
      <a
        className="skip"
        href="#workspace-main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("workspace-main")?.focus();
        }}
      >
        {t("Skip to content", "انتقل إلى المحتوى")}
      </a>
      <aside className="sidebar">{nav()}</aside>
      {menu && (
        <Modal title={t("Navigation", "التنقل")} close={() => setMenu(false)}>
          <div className="mobile-nav">{nav()}</div>
        </Modal>
      )}
      <div className="canvas">
        <header className="topbar">
          <button
            aria-label={t("Open navigation", "فتح التنقل")}
            className="hamburger icon-btn"
            onClick={() => setMenu(true)}
          >
            <Icon name="menu" />
          </button>
          <div className="crumb">
            {t("Workspace", "مساحة العمل")} <Icon name="chevron" size={13} />
            <strong>{t(active[1], active[2])}</strong>
          </div>
          <div className="top-tools">
            <Badge tone={sample ? "amber" : "green"}>
              {sample
                ? t("Sample workspace", "مساحة تجريبية")
                : t("Local workspace", "المساحة المحلية")}
            </Badge>
            <button className="lang-btn" onClick={toggle}>
              <Icon name="globe" size={16} />
              {locale === "en" ? "العربية" : "English"}
            </button>
            <button
              aria-label={t("Open alerts", "فتح التنبيهات")}
              className="icon-btn"
              onClick={() => go("reconciliation")}
            >
              <Icon name="bell" />
            </button>
            <span className="avatar header-avatar">
              {name.slice(0, 1).toUpperCase()}
            </span>
          </div>
        </header>
        <main tabIndex={-1} id="workspace-main" className="workspace">
          <div
            className={
              page === "overview"
                ? "pageheading overview-heading"
                : "pageheading"
            }
          >
            {page === "overview" && (
              <div className="engraving" aria-hidden="true" />
            )}
            <div>
              <h1 tabIndex={-1} ref={heading}>
                {t(active[1], active[2])}
              </h1>
              <p>{t(active[3], active[4])}</p>
            </div>
            {page === "overview" && (
              <div className="heading-tools">
                <span className="date-chip">
                  <Icon name="calendar" size={16} />
                  {stamp(
                    sample ? sampleDay : new Date().toISOString(),
                    locale,
                    true,
                  )}{" "}
                  · {t("Dubai", "دبي")}
                </span>
                {!sample && data.loaded && !data.agents.length ? (
                  <button className="primary" onClick={addAgent}>
                    <Icon name="plus" />
                    {t("Add agent", "إضافة وكيل")}
                  </button>
                ) : (
                  <button className="primary" onClick={() => go("topups")}>
                    {t("Review top-ups", "مراجعة طلبات الشحن")}{" "}
                    <Icon name="arrow" size={15} />
                  </button>
                )}
              </div>
            )}
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {!sample && data.errors.length > 0 && (
            <p className="notice" role="status">
              {t("Could not load", "تعذر تحميل")} {data.errors.join(", ")}.{" "}
              <button className="textlink" onClick={data.refresh}>
                {t("Retry", "إعادة المحاولة")}
              </button>
            </p>
          )}
          {page === "overview" ? (
            <Overview
              pending={!sample && data.busy}
              data={view}
              sample={sample ? s : undefined}
              go={go}
            />
          ) : sample ? (
            <SampleSection key={page} page={page} s={s} set={set} />
          ) : (
            <ConnectedSection
              key={page}
              page={page}
              data={data}
              actor={actor!}
              add={addAgent}
            />
          )}
          <footer className="work-footer">
            <span role="status">
              {sample
                ? t(
                    "Synthetic records · Changes last for this visit",
                    "سجلات تجريبية · التغييرات لهذه الزيارة",
                  )
                : data.busy
                  ? <NpayLoader compact label={t(
                      "Loading workspace data…",
                      "جارٍ تحميل بيانات مساحة العمل…",
                    )} />
                  : t("Npay master administration", "إدارة Npay الرئيسية")}
            </span>

          </footer>
        </main>
      </div>
      {draft && actor && !sample && (
        <OnboardingForm
          owner={actor.id}
          initialDraft={draft}
          onDismiss={dismissAgent}
          onCreated={(record) => {
            data.agentCreated(record);
            data.refresh();
            dismissAgent();
            go("agents");
          }}
        />
      )}
    </div>
  );
}
