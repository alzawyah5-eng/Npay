"use client";
import { useState } from "react";
import { downloadCsv, type Transfer } from "../workspace/model";
import { TransferTable } from "../workspace/overview";
import { useLanguage } from "../workspace/language";
import { Icon, Empty } from "../workspace/ui";
export function Reports({
  rows,
  sample,
}: {
  rows: Transfer[] | null;
  sample: boolean;
}) {
  const { t } = useLanguage(),
    [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    [route, setRoute] = useState(""),
    [agent, setAgent] = useState(""),
    [last, setLast] = useState("");
  const day = (at: string) =>
    new Date(Date.parse(at) + 4 * 3600000).toISOString().slice(0, 10);
  const invalid = !!(start && end && start > end);
  const list = (rows ?? []).filter(
    (r) =>
      (!start || day(r.at) >= start) &&
      (!end || day(r.at) <= end) &&
      (!route || r.route === route) &&
      (!agent || r.agent === agent),
  );
  return (
    <section className="card">
      <div className="cardhead">
        <div>
          <h2>{t("Transfer register", "سجل التحويلات")}</h2>
          <small>
            {t(
              "Loaded records · Dubai calendar dates",
              "السجلات المتاحة · تواريخ دبي",
            )}
          </small>
        </div>
        <button
          className="primary"
          disabled={!list.length || invalid}
          onClick={() => {
            downloadCsv((sample ? "sample" : "npay") + "-transfer-register", [
              [
                "Reference",
                "Corridor",
                "Status",
                "Observed at (UTC)",
                "Send amount",
                "Receiving amount",
              ],
              ...list.map((r) => [
                r.id,
                r.route,
                r.state,
                r.at,
                r.source ?? "",
                r.receive ?? "",
              ]),
            ]);
            setLast(t("CSV downloaded", "تم تنزيل CSV"));
          }}
        >
          <Icon name="download" />
          {t("Export CSV", "تصدير CSV")}
        </button>
      </div>
      <div className="report-filters">
        <label>
          {t("From", "من")}
          <input
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          {t("Through", "إلى")}
          <input
            type="date"
            min={start}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <label>
          {t("Corridor", "المسار")}
          <select
            aria-label={t("Corridor", "المسار")}
            value={route}
            onChange={(e) => setRoute(e.target.value)}
          >
            <option value="">{t("All corridors", "جميع المسارات")}</option>
            {[...new Set(rows?.map((r) => r.route))].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        {sample && (
          <label>
            {t("Agent", "الوكيل")}
            <select
              aria-label={t("Agent", "الوكيل")}
              value={agent}
              onChange={(e) => setAgent(e.target.value)}
            >
              <option value="">{t("All agents", "جميع الوكلاء")}</option>
              {[...new Set(rows?.map((r) => r.agent))].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {last && (
        <p className="notice" role="status">
          {last}
        </p>
      )}
      {invalid ? (
        <p role="alert">
          {t(
            "End date must follow the start date.",
            "يجب أن يكون تاريخ النهاية بعد تاريخ البداية.",
          )}
        </p>
      ) : rows ? (
        <TransferTable rows={list} filter={false} />
      ) : (
        <Empty
          title={t("Report data unavailable", "بيانات التقرير غير متاحة")}
        />
      )}
    </section>
  );
}
