"use client";
import { NpayLoader } from "./npay-loader";
import {AgentAssistance} from '../accounts/agent-assistance';
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { adminRequest, type Account } from "../accounts/api";
import type { Monitor } from "../transfers/finxplor-monitor";
import { VerificationAlerts } from "../reconciliation/verification-alerts";
import { useLanguage, stamp } from "./language";
import { DataList, Empty, Grid, Icon, Modal, SectionLoading } from "./ui";
import { amount, type Section, type Transfer } from "./model";
import { TransferTable } from "./overview";
import { Reports } from "../reports/register";
import { OperationalRegister } from "./operational-register";
const FinxplorDrafts = dynamic(
  () => import("../transfers/finxplor-drafts").then((m) => m.FinxplorDrafts),
  { loading: SectionLoading },
);
const FinxplorMonitor = dynamic(
  () => import("../transfers/finxplor-monitor").then((m) => m.FinxplorMonitor),
  { loading: SectionLoading },
);
const ProviderPricing = dynamic(
  () => import("../pricing/provider-pricing").then((m) => m.ProviderPricing),
  { loading: SectionLoading },
);

function useAdminRead<T>(path: string, needed: boolean, revision: number) {
  const [value, setValue] = useState<T | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!needed) return;
    const controller = new AbortController();
    setPending(true);
    setFailed(false);
    adminRequest<T>(path, undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setValue(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setValue(null);
          setFailed(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [path, needed, revision]);
  return { value, setValue, busy: needed && (pending || (value === null && !failed)), failed: needed && failed };
}

export function useConnected(enabled: boolean, section: Section) {
  const [revision, refresh] = useState(0);
  const directory = useAdminRead<{ agents: Account[] }>(
    "agents", enabled && (section === "overview" || section === "agents"), revision,
  );
  const monitoring = useAdminRead<Monitor>(
    "finxplor/drafts/monitoring",
    enabled && ["overview", "transfers", "pricing", "reconciliation", "reports", "staff"].includes(section),
    revision,
  );
  const walletDrafts = useAdminRead<{ items: Array<{
    id: string; agent: string; route: string; amountMinor: string; createdAt: string; status?: string;
  }> }>("wallet-transfer-drafts", enabled && section === "transfers", revision);
  const agents = directory.value?.agents ?? [];
  const loaded = directory.value !== null;
  const monitor = monitoring.value;
  const busy = directory.busy || monitoring.busy;
  const errors = [
    ...(directory.failed ? ["Agent directory"] : []),
    ...(monitoring.failed ? ["Finxplor monitoring"] : []),
  ];
  const job = monitor?.jobs.find((j) => j.kind === "wallet");
  const details = (
    job?.outcome === "ERROR" ? job?.last_success_details : job?.details
  ) as { available?: { amountMinor: string; currency: string } } | null;
  const transfers = useMemo<Transfer[] | null>(
    () =>
      monitor?.transfers
        ? monitor.transfers
            .map((r) => ({
              id: r.reference,
              route: "Finxplor",
              state: r.contradictory
                ? "Conflicting status"
                : (r.last_reported_status ?? "Unknown"),
              at: r.last_seen,
            }))
            .sort((a, b) => b.at.localeCompare(a.at))
        : null,
    [monitor],
  );
  return {
    agents,
    loaded,
    walletDrafts,
    monitor,
    busy,
    errors,
    revision,
    refresh: () => refresh((n) => n + 1),
    agentCreated: (agent: Account) => {
      directory.setValue((previous) => ({ agents: [agent, ...(previous?.agents ?? []).filter((a) => a.id !== agent.id)] }));
    },
    overview: {
      agentCount: loaded ? agents.length : null,
      transfers,
      alertCount: monitor
        ? monitor.jobs.filter(
            (j) => j.outcome === "ALERT" || j.outcome === "ERROR",
          ).length
        : null,
      providerAvailable: details?.available
        ? amount(details.available.amountMinor, details.available.currency)
        : null,
      observedAt: job?.last_success ?? null,
    },
  };
}
export function ConnectedSection({
  page,
  data,
  actor,
  add,
}: {
  page: Section;
  data: ReturnType<typeof useConnected>;
  actor: Account;
  add: () => void;
}) {
  const { t, locale } = useLanguage(),
    [detail, show] = useState<Account | null>(null);
  if (
    page === "wallets" ||
    page === "topups" ||
    page === "customers" ||
    page === "kyc"
  )
    return <OperationalRegister key={page} section={page} revision={data.revision} />;
  if (page === "agents")
    return (
      <>
        <section className="card">
          <div className="cardhead">
            <h2>{t("Agent directory", "دليل الوكلاء")}</h2>
            <button className="primary" onClick={add}>
              <Icon name="plus" />
              {t("Add agent", "إضافة وكيل")}
            </button>
          </div>
          {data.loaded ? (
            <Grid
              key={data.agents[0]?.id}
              filter
              label="Agent directory"
              empty={t("No agent added yet", "لم تتم إضافة وكيل بعد")}
              headers={[
                t("Agent ID", "رقم الوكيل"),
                t("Full name", "الاسم الكامل"),
                t("Email address", "البريد الإلكتروني"),
                t("Role", "الدور"),
              ]}
              rows={data.agents.map((agent) => ({
                key: agent.id,
                match: (agent.agentCode ?? "") + " " + agent.name + " " + agent.email,
                open: () => show(agent),
                cells: [agent.agentCode ?? "—", agent.name, agent.email, t("Agent", "وكيل")],
              }))}
            />
          ) : (
            <Empty
              title={
                data.busy
                  ? <NpayLoader compact label={t("Loading directory…", "جارٍ تحميل الدليل…")} />
                  : t("Agent directory unavailable", "دليل الوكلاء غير متاح")
              }
            />
          )}
          {detail && (
            <Modal title={detail.name} close={() => show(null)}>
              <DataList
                items={[
                  [t("Account reference", "مرجع الحساب"), detail.id],
                  [t("Email address", "البريد الإلكتروني"), detail.email],
                  [
                    t("Access", "الوصول"),
                    t("Agent mobile application", "تطبيق الوكيل"),
                  ],
                ]}
              />
            </Modal>
          )}
        </section>
        <AgentAssistance agents={data.agents} />
      </>
    );
  if (page === "transfers")
    return (
      <>
        <section className="card">
          <div className="cardhead">
            <h2>{t("Provider transfer register", "سجل تحويلات المزود")}</h2>
          </div>
          {data.overview.transfers ? (
            <TransferTable rows={data.overview.transfers} />
          ) : (
            <Empty
              title={t(
                "No transfer register available",
                "سجل التحويلات غير متاح",
              )}
            />
          )}
        </section>
        <section className="card">
          <div className="cardhead"><h2>{t("Wallet transfer activity","نشاط تحويلات المحفظة")}</h2></div>
          {data.walletDrafts.busy ? <SectionLoading /> : data.walletDrafts.failed ?
            <p role="alert">{t("Could not load wallet transfer activity.","تعذر تحميل المسودات.")}</p> :
            <Grid label={t("Wallet transfer activity","نشاط تحويلات المحفظة")} headers={[t("Reference","المرجع"),t("Agent","الوكيل"),t("Delivery method","طريقة التسليم"),t("Amount","المبلغ"),t("Status","الحالة"),t("Created","تاريخ الإنشاء")]}
              rows={(data.walletDrafts.value?.items ?? []).map(row => ({key:row.id, cells:[
                row.id,row.agent,row.route === "BDT_BKASH" ? "bKash" : "GCash",amount(row.amountMinor),row.status??"DRAFT",stamp(row.createdAt,locale)
              ]}))} empty={t("No wallet transfer activity.","لا توجد مسودات تحويل.")} />}
        </section>
        <div className="card legacy">
          <FinxplorDrafts />
        </div>
      </>
    );
  if (page === "reports")
    return <Reports rows={data.overview.transfers} sample={false} />;
  if (page === "pricing")
    return (
      <ProviderPricing
        monitor={data.monitor}
        refreshObservations={data.refresh}
        observationsLoading={data.busy}
      />
    );
  if (page === "reconciliation")
    return (
      <>
        {page === "reconciliation" && (
          <div className="alerts">
            <VerificationAlerts />
          </div>
        )}
        <div className="card legacy">
          <FinxplorMonitor
            data={data.monitor}
            error={data.errors.includes("Finxplor monitoring")}
            refresh={data.refresh}
          />
        </div>
      </>
    );
  if (page === "staff")
    return (
      <>
        <section className="card">
          <div className="cardhead">
            <h2>{t("Current administrator", "المسؤول الحالي")}</h2>
          </div>
          <DataList
            items={[
              [t("Name", "الاسم"), actor.name],
              [t("Email", "البريد الإلكتروني"), actor.email],
              [
                t("Role", "الدور"),
                t("Master administrator", "المسؤول الرئيسي"),
              ],
            ]}
          />
        </section>
        <section className="card">
          <div className="cardhead">
            <h2>{t("Provider audit events", "أحداث تدقيق المزود")}</h2>
          </div>
          <Grid
            filter
            label="Audit"
            empty={t("No events available", "لا توجد أحداث متاحة")}
            headers={[
              t("Event", "الحدث"),
              t("Result", "النتيجة"),
              t("Recorded · Dubai", "سُجل · دبي"),
            ]}
            rows={(data.monitor?.audit ?? []).map((r, i) => ({
              key: String(i),
              match: r.kind + " " + r.code,
              time: r.recorded_at,
              cells: [r.kind, r.code, stamp(r.recorded_at, locale)],
            }))}
          />
        </section>
      </>
    );
  return (
    <section className="card unavailable">
      <span className="empty-icon">
        <Icon name={page} size={26} />
      </span>
      <h2>{t("Awaiting an admin API", "في انتظار واجهة المسؤول")}</h2>
      <p>
        {t(
          "This workflow is not available from the connected admin API.",
          "تتطلب هذه العملية واجهة خلفية مخصصة لجلسة المسؤول. يمكنك تجربتها باستخدام سجلات تجريبية منفصلة.",
        )}
      </p>
    </section>
  );
}
