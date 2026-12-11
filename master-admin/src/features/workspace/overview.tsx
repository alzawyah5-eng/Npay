"use client";
import { NpayLoader } from "./npay-loader";
import { useState } from "react";
import { Badge, DataList, Empty, Grid, Icon, Metric, Modal } from "./ui";
import {
  amount,
  downloadCsv,
  tone,
  type Section,
  type Transfer,
} from "./model";
import { sampleDay, type Sample } from "./sample";
import { stamp, useLanguage } from "./language";
export type OverviewData = {
  transfers: Transfer[] | null;
  agentCount: number | null;
  providerAvailable: string | null;
  observedAt: string | null;
  alertCount: number | null;
};
export function TransferTable({
  rows,
  compact = false,
  filter = true,
}: {
  rows: Transfer[];
  compact?: boolean;
  filter?: boolean;
}) {
  const { t, locale } = useLanguage();
  const [detail, select] = useState<Transfer | null>(null);
  return (
    <>
      <Grid
        key={compact ? "mini" : "full"}
        label={t("Transfer register", "سجل التحويلات")}
        filter={!compact && filter}
        empty={t("No transfers reported", "لم تسجل تحويلات")}
        headers={[
          t("Transfer reference", "مرجع التحويل"),
          t("Corridor", "المسار"),
          t("Send amount", "مبلغ الإرسال"),
          t("Status", "الحالة"),
          t("Updated · Dubai", "آخر تحديث · دبي"),
        ]}
        rows={(compact ? rows.slice(0, 5) : rows).map((r) => ({
          key: r.id,
          time: r.at,
          match: [r.id, r.route, r.agent, r.state].join(" "),
          status: r.state,
          open: () => select(r),
          cells: [
            <bdi key="id">{r.id}</bdi>,
            r.route,
            r.source ?? "—",
            <Badge key="state" tone={tone(r.state)}>
              {r.state}
            </Badge>,
            stamp(r.at, locale),
          ],
        }))}
      />
      {detail && (
        <Modal
          title={t("Transfer details", "تفاصيل التحويل")}
          close={() => select(null)}
        >
          <p className="record-id">
            <bdi>{detail.id}</bdi>
          </p>
          <Badge tone={tone(detail.state)}>{detail.state}</Badge>
          <DataList
            items={[
              [t("Corridor", "المسار"), detail.route],
              [t("Send amount", "مبلغ الإرسال"), detail.source],
              [t("Receiving amount", "مبلغ الاستلام"), detail.receive],
              [t("Service fee", "رسوم الخدمة"), detail.fee],
              [
                t("Last observation · Dubai", "آخر متابعة · دبي"),
                stamp(detail.at, locale),
              ],
            ]}
          />
          {detail.agent && (
            <>
              <h3>{t("Transfer evidence", "أدلة التحويل")}</h3>
              <DataList
                items={[
                  [
                    t("Accepted quote", "عرض السعر المقبول"),
                    "QUOTE-" + detail.id,
                  ],
                  [
                    t("Verified sample payment", "دفعة تجريبية متحققة"),
                    "PAY-" + detail.id,
                  ],
                  [t("Agent", "الوكيل"), detail.agent],
                ]}
              />
              <h3>{t("Timeline", "التسلسل الزمني")}</h3>
              <ol className="timeline">
                <li>{t("Reservation recorded", "تم تسجيل الحجز")}</li>
                <li>{t("Instruction submitted", "تم تقديم التعليمات")}</li>
                <li>{detail.state}</li>
              </ol>
            </>
          )}
          {detail.reserved && (
            <p className="notice">
              {t(
                "Outcome unknown. The reservation is retained. Do not send again.",
                "النتيجة غير معروفة. تم الاحتفاظ بالحجز. لا تعد الإرسال.",
              )}{" "}
              <bdi>{detail.reserved}</bdi>
            </p>
          )}
          {detail.agent && detail.state === "Completed" && (
            <button
              type="button"
              className="secondary"
              onClick={() =>
                downloadCsv("sample-masked-receipt", [
                  [t("Sample receipt", "إيصال تجريبي"), detail.id],
                  ["Status", detail.state],
                  ["Amount", detail.source ?? ""],
                  ["Received", detail.receive ?? ""],
                  ["Fee", detail.fee ?? ""],
                ])
              }
            >
              <Icon name="download" />
              {t("Sample receipt", "إيصال تجريبي")}
            </button>
          )}
        </Modal>
      )}
    </>
  );
}
function Activity({ rows, day }: { rows: Transfer[]; day: string }) {
  const { t, locale } = useLanguage(),
    [period, setPeriod] = useState(7);
  const msPerDay = 86_400_000;
  const dubaiDay = (value: string) =>
    Math.floor((Date.parse(value) + 4 * 3_600_000) / msPerDay);
  const first = dubaiDay(day) - period + 1;
  const bins = Array.from({ length: period }, (_, i) => ({
    day: new Date((first + i) * msPerDay),
    count: 0,
  }));
  for (const record of rows) {
    const bin = bins[dubaiDay(record.at) - first];
    if (bin) bin.count++;
  }
  const max = Math.max(3, ...bins.map((b) => b.count)),
    total = bins.reduce((n, b) => n + b.count, 0);
  return (
    <section className="card activity">
      <div className="cardhead">
        <div>
          <h2>{t("Transfer activity", "نشاط التحويلات")}</h2>
          <small>
            {t("Transfer observations by day", "عدد التحويلات المرصودة يومياً")}
          </small>
        </div>
        <select
          aria-label={t("Chart period", "فترة المخطط")}
          value={period}
          onChange={(e) => setPeriod(+e.target.value)}
        >
          <option value={7}>{t("Last 7 days", "آخر ٧ أيام")}</option>
          <option value={14}>{t("Last 14 days", "آخر ١٤ يوماً")}</option>
        </select>
      </div>
      {total ? (
        <div
          className="chart"
          dir="ltr"
          role="img"
          aria-label={bins
            .map((b) => b.day.toISOString().slice(0, 10) + ": " + b.count)
            .join(", ")}
        >
          <div className="chart-axis">
            <span>{max}</span>
            <span>{Math.round(max / 2)}</span>
            <span>0</span>
          </div>
          <div className="bars">
            {bins.map((b, i) => (
              <div className="bar-col" key={i}>
                <div
                  className={"bar " + (i === period - 1 ? "latest" : "")}
                  style={{ height: (100 * b.count) / max + "%" }}
                  title={b.day.toISOString().slice(0, 10) + " · " + b.count}
                />
                <span>
                  {b.day.toLocaleDateString(locale, {
                    weekday: period === 7 ? "short" : undefined,
                    day: period === 14 ? "numeric" : undefined,
                    timeZone: "UTC",
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <Empty
          title={t(
            "No observations in this period",
            "لا توجد عمليات مرصودة خلال الفترة",
          )}
        />
      )}
    </section>
  );
}
export function Overview({
  pending,
  data,
  sample,
  go,
}: {
  pending: boolean;
  data: OverviewData;
  sample?: Sample;
  go: (page: Section) => void;
}) {
  const { t, locale } = useLanguage(),
    { transfers, agentCount, providerAvailable, observedAt, alertCount } = data;
  const topups = sample?.requests.filter((r) => r.state === "Requested").length,
    kyc = sample?.customers.filter((c) => c.state === "Submitted").length;
  const items = sample
    ? [
        {
          page: "topups" as const,
          text: t("Top-ups awaiting review", "طلبات شحن للمراجعة"),
          n: topups,
        },
        {
          page: "kyc" as const,
          text: t("Identity reviews", "مراجعات الهوية"),
          n: kyc,
        },
        {
          page: "reconciliation" as const,
          text: t("Unresolved holds", "الحجوزات المفتوحة"),
          n: sample.hold === "Resolved" ? 0 : 1,
        },
      ]
    : [
        {
          page: "reconciliation" as const,
          text: t("Provider alerts", "تنبيهات المزود"),
          n: alertCount,
        },
        {
          page: "transfers" as const,
          text: t("Observed transfers", "التحويلات المرصودة"),
          n: transfers?.length,
        },
      ];
  return (
    <>
      <div className="metrics overview-metrics">
        <Metric
          icon={sample ? "wallets" : "layers"}
          label={
            sample
              ? t("Treasury available", "رصيد الخزينة المتاح")
              : t("Provider available", "الرصيد المتاح لدى المزود")
          }
          value={sample ? amount(sample.treasury) : (providerAvailable ?? "—")}
          note={
            sample
              ? t("Unallocated capacity", "رصيد غير مخصص")
              : observedAt
                ? stamp(observedAt, locale) + " · " + t("Dubai", "دبي")
                : t("Awaiting wallet observation", "في انتظار بيانات المحفظة")
          }
        />
        <Metric
          icon="agents"
          label={t("Registered agents", "الوكلاء المسجلون")}
          value={agentCount ?? "—"}
          note={t("Agent directory", "دليل الوكلاء")}
        />
        <Metric
          icon="transfers"
          label={t("Transfers observed", "التحويلات المرصودة")}
          value={transfers?.length ?? "—"}
          note={t("Loaded transfer records", "سجلات التحويل المتاحة")}
        />
        <Metric
          icon="reconciliation"
          label={t("Needs attention", "يتطلب المتابعة")}
          value={
            sample
              ? (topups ?? 0) +
                (kyc ?? 0) +
                (sample.hold === "Resolved" ? 0 : 1)
              : (alertCount ?? "—")
          }
          note={
            sample
              ? t("Across operational queues", "عبر قوائم العمليات")
              : t("Provider monitoring alerts", "تنبيهات متابعة المزود")
          }
        />
      </div>
      <div className="overview-split">
        {transfers === null ? (
          <section className="card">
            <div className="cardhead">
              <h2>{t("Transfer activity", "نشاط التحويلات")}</h2>
            </div>
            <Empty
              title={
                pending
                  ? <NpayLoader compact label={t(
                      "Loading transfer observations…",
                      "جارٍ تحميل بيانات التحويلات…",
                    )} />
                  : t(
                      "Transfer observations unavailable",
                      "بيانات التحويلات غير متاحة",
                    )
              }
            />
          </section>
        ) : (
          <Activity
            rows={transfers}
            day={sample ? sampleDay : new Date().toISOString()}
          />
        )}
        <section className="card attention">
          <div className="cardhead">
            <h2>{t("Needs attention", "يتطلب المتابعة")}</h2>
            <Icon name="bell" />
          </div>
          {items.map((it) => (
            <button className="queue" key={it.page} onClick={() => go(it.page)}>
              <i>
                <Icon name={it.page} />
              </i>
              <span>{it.text}</span>
              <b>{it.n ?? "—"}</b>
              <Icon name="chevron" size={15} />
            </button>
          ))}
        </section>
      </div>
      <section className="card">
        <div className="cardhead">
          <div>
            <h2>{t("Recent transfers", "أحدث التحويلات")}</h2>
            <small>{t("Latest observed status", "آخر حالة مرصودة")}</small>
          </div>
          <button className="textlink" onClick={() => go("transfers")}>
            {t("View transfers", "عرض التحويلات")}{" "}
            <Icon name="arrow" size={16} />
          </button>
        </div>
        {transfers ? (
          <TransferTable rows={transfers} compact />
        ) : (
          <Empty
            title={
              pending
                ? <NpayLoader compact label={t(
                    "Loading transfer observations…",
                    "جارٍ تحميل بيانات التحويلات…",
                  )} />
                : t(
                    "Transfer observations unavailable",
                    "بيانات التحويلات غير متاحة",
                  )
            }
          />
        )}
      </section>
    </>
  );
}
