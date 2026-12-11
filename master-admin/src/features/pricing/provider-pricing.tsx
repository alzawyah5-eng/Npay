"use client";
import { useState } from "react";
import { AgentRatePublications } from "./agent-rate-publications";
import type { Monitor } from "../transfers/finxplor-monitor";
import { Badge, DataList, Empty, Grid, Modal } from "../workspace/ui";
import { useLanguage, stamp } from "../workspace/language";

type Route = {
  optionId: string;
  currency: string;
  deliveryMethod: string;
  label: string;
  eligible: boolean;
};
export function ProviderPricing({
  monitor,
  refreshObservations,
  observationsLoading,
}: {
  monitor: Monitor | null;
  refreshObservations: () => void;
  observationsLoading: boolean;
}) {
  const { t, locale } = useLanguage(),
    [selection, select] = useState<Route | null>(null);
  if (!monitor)
    return (
      <>
        <AgentRatePublications
          monitor={monitor}
          refreshObservations={refreshObservations}
          observationsLoading={observationsLoading}
        />
        <section className="card">
          <Empty
            title={t("Payout routes unavailable", "مسارات الصرف غير متاحة")}
          />
        </section>
      </>
    );
  const routeJob = monitor.jobs.find((j) => j.kind === "routes");
  const stored = (
    routeJob?.outcome === "ERROR"
      ? routeJob.last_success_details
      : routeJob?.details
  ) as { options?: Route[] } | null;
  const routes = Array.isArray(stored?.options) ? stored.options : [];
  return (
    <>
      <AgentRatePublications
        monitor={monitor}
        refreshObservations={refreshObservations}
        observationsLoading={observationsLoading}
      />
      <section className="card">
        <div className="cardhead">
          <div>
            <h2>{t("Payout routes", "مسارات الصرف")}</h2>
            <small>
              {t("Last successful observation", "آخر متابعة ناجحة")} ·{" "}
              {stamp(routeJob?.last_success, locale)} · {t("Dubai", "دبي")}
            </small>
          </div>
          <Badge tone="neutral">{t("Sandbox", "بيئة تجريبية")}</Badge>
        </div>
        {routeJob?.outcome === "ERROR" && (
          <p className="notice">
            {t(
              "Latest inquiry failed. Showing the last available route observation.",
              "تعذر آخر استعلام. تعرض القائمة أحدث بيانات المسارات المتاحة.",
            )}
          </p>
        )}
        <Grid
          filter
          label="Available payout options"
          empty={t("No payout routes reported", "لا توجد مسارات صرف مسجلة")}
          headers={[
            t("Provider option", "خيار المزود"),
            t("Currency", "العملة"),
            t("Delivery method", "طريقة التسليم"),
            t("Quote eligibility", "أهلية عرض السعر"),
          ]}
          rows={routes.map((r) => ({
            key: r.optionId,
            match: [r.label, r.currency, r.deliveryMethod].join(" "),
            open: () => select(r),
            cells: [
              r.label,
              r.currency,
              r.deliveryMethod,
              <Badge key="e" tone={r.eligible ? "green" : "amber"}>
                {r.eligible
                  ? t("Indicative quote", "عرض استرشادي")
                  : t("Unverified", "غير متحقق")}
              </Badge>,
            ],
          }))}
        />
      </section>
      {selection && (
        <Modal title={selection.label} close={() => select(null)}>
          <DataList
            items={[
              [t("Provider option ID", "معرف خيار المزود"), selection.optionId],
              [t("Delivery method", "طريقة التسليم"), selection.deliveryMethod],
              [t("Currency", "العملة"), selection.currency],
              [
                t("Eligibility applies to", "نطاق الأهلية"),
                t("Indicative quotes only", "عروض الأسعار الاسترشادية فقط"),
              ],
            ]}
          />
        </Modal>
      )}
    </>
  );
}
