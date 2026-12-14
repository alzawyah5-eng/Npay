"use client";
import { NpayLoader } from "../workspace/npay-loader";
import { useCallback, useEffect, useRef, useState } from "react";
import { adminRequest } from "../accounts/api";
import type { Monitor } from "../transfers/finxplor-monitor";
import { useLanguage, stamp } from "../workspace/language";
import { Grid, Modal } from "../workspace/ui";

type Source = "MANUAL" | "PROVIDER" | "WITHDRAWN";
type Pair = {
  baseCurrency: string;
  currency: string;
  publication: {
    revision: number;
    source: Source;
    rate: string | null;
    expiresAt: string | null;
    active: boolean;
  } | null;
  provider: {
    id: string | null;
    rate: string | null;
    status: string;
    usableUntil: string | null;
  } | null;
};
const endpoint = "finxplor/pricing";
function RateEditor({
  pair,
  close,
  saved,
}: {
  pair: Pair;
  close: () => void;
  saved: () => void;
}) {
  const { t, locale } = useLanguage();
  const [source, setSource] = useState<Source>("MANUAL"),
    [rate, setRate] = useState(""),
    [minutes, setMinutes] = useState(60),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const previous = useRef({ payload: "", id: "" });
  const provider = pair.provider;
  const eligible =
    provider?.status === "CURRENT" &&
    Date.parse(provider.usableUntil ?? "") > Date.now();
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const body = {
      baseCurrency: pair.baseCurrency,
      currency: pair.currency,
      expectedRevision: pair.publication?.revision ?? 0,
      source,
      ...(source === "WITHDRAWN" ? {} : { minutes }),
      ...(source === "MANUAL"
        ? { rate: rate.trim() }
        : source === "PROVIDER"
          ? { observationId: provider?.id }
          : {}),
    };
    const payload = JSON.stringify(body);
    if (previous.current.payload !== payload)
      previous.current = { payload, id: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      await adminRequest(endpoint, { ...body, requestId: previous.current.id });
      saved();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t("Publication failed.", "تعذر نشر السعر."),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={
        t("Manage agent rate", "إدارة سعر الوكلاء") + " · " + pair.baseCurrency + "/" + pair.currency
      }
      close={() => {
        if (!busy) close();
      }}
    >
      <form className="form-stack" onSubmit={submit}>
        <label>
          {t("Price source", "مصدر السعر")}
          <select
            value={source}
            disabled={busy}
            onChange={(e) => setSource(e.target.value as Source)}
          >
            <option value="MANUAL">{t("Manual rate", "سعر يدوي")}</option>
            {pair.baseCurrency === "USD" && <option value="PROVIDER" disabled={!eligible}>
              {t("Finxplor provider rate", "سعر مزود فين إكسبلور")}
            </option>}
            {pair.publication?.active && (
              <option value="WITHDRAWN">
                {t("Withdraw published rate", "سحب السعر المنشور")}
              </option>
            )}
          </select>
        </label>
        {pair.baseCurrency === "USD" && !eligible && (
          <small>
            {t(
              "Provider publishing requires a fresh observation with a confirmed expiry.",
              "يتطلب نشر سعر المزود رصداً حديثاً بوقت انتهاء مؤكد.",
            )}{" "}
            {provider?.status}
          </small>
        )}
        {source === "MANUAL" && (
          <label>
            {t("Rate per 1 " + pair.baseCurrency, "السعر لكل 1 " + pair.baseCurrency) +
              " (" +
              pair.currency +
              ")"}
            <input
              required
              inputMode="decimal"
              autoComplete="off"
              maxLength={26}
              value={rate}
              disabled={busy}
              onChange={(e) => setRate(e.target.value)}
              pattern={"(0|[1-9][0-9]{0,6})([.][0-9]{1,18})?"}
            />
          </label>
        )}
        {source === "PROVIDER" && (
          <p>
            1 USD = {provider?.rate} {pair.currency}
            <br />
            {t("Provider rate usable until", "سعر المزود صالح حتى")}{" "}
            {stamp(provider?.usableUntil, locale)} · {t("Dubai", "دبي")}
          </p>
        )}
        {source !== "WITHDRAWN" && (
          <label>
            {t("Publish for up to", "مدة النشر القصوى")}
            <select
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
              disabled={busy}
            >
              <option value={15}>{t("15 minutes", "١٥ دقيقة")}</option>
              <option value={60}>{t("1 hour", "ساعة واحدة")}</option>
              <option value={240}>{t("4 hours", "٤ ساعات")}</option>
              <option value={1440}>{t("24 hours", "٢٤ ساعة")}</option>
            </select>
          </label>
        )}
        <p>
          {source === "WITHDRAWN"
            ? t(
                "Agents will stop seeing this publication on new transfers.",
                "سيتوقف عرض هذا السعر للوكلاء في التحويلات الجديدة.",
              )
            : t(
                "All agents will see this indicative price for new sandbox estimates. Saved drafts keep their original rate.",
                "سيظهر هذا السعر الاسترشادي لجميع الوكلاء للتقديرات التجريبية الجديدة. تحتفظ المسودات المحفوظة بسعرها الأصلي.",
              )}
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button
          className="primary"
          disabled={busy || (source === "PROVIDER" && !eligible)}
        >
          {busy
            ? <NpayLoader compact label={t("Saving…", "جارٍ الحفظ…")} />
            : source === "WITHDRAWN"
              ? t("Withdraw rate", "سحب السعر")
              : t("Publish to agents", "نشر للوكلاء")}
        </button>
      </form>
    </Modal>
  );
}
export function AgentRatePublications({
  monitor,
  refreshObservations,
  observationsLoading,
}: {
  monitor: Monitor | null;
  refreshObservations: () => void;
  observationsLoading: boolean;
}) {
  const { t, locale } = useLanguage();
  const [pairs, setPairs] = useState<Pair[]>([]),
    [edit, setEdit] = useState<Pair | null>(null),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [now, setNow] = useState(Date.now);
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setLoading(true);
    setError("");
    try {
      const data = await adminRequest<{ pairs: Pair[] }>(
        endpoint,
        undefined,
        request.signal,
      );
      if (!request.signal.aborted) {
        setPairs(data.pairs.map(pair => ({...pair, baseCurrency: pair.baseCurrency ?? "USD"})));
        setNow(Date.now());
      }
    } catch (e) {
      if (!request.signal.aborted)
        setError(e instanceof Error ? e.message : "Pricing unavailable");
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    return () => pending.current?.abort();
  }, [refresh]);
  useEffect(() => {
    const expiries = pairs.flatMap(({ publication }) => {
      const expiry = Date.parse(publication?.expiresAt ?? "");
      return publication?.active && expiry > now ? [expiry] : [];
    });
    if (!expiries.length) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(2147483647, Math.max(0, Math.min(...expiries) - Date.now()) + 1),
    );
    return () => clearTimeout(timer);
  }, [pairs, now]);
  const publications = new Map(
    pairs.map((pair) => [pair.baseCurrency + "/" + pair.currency, pair]),
  );
  const observations = new Map(
    (monitor?.jobs ?? [])
      .filter((job) => job.kind === "rate")
      .map((job) => [job.subject, job]),
  );
  const currencyPairs = Array.from(
    new Set([...publications.keys(), ...observations.keys()]),
  ).sort();
  return (
    <section className="card exchange-rates">
      <div className="cardhead">
        <div>
          <h2>{t("Exchange rates", "أسعار الصرف")}</h2>
          <small>
            {t(
              "Indicative sandbox rates: published agent prices and provider observations",
              "أسعار تجريبية استرشادية: الأسعار المنشورة للوكلاء وأسعار المزود المرصودة",
            )}
          </small>
        </div>
        <button
          onClick={() => {
            void refresh();
            refreshObservations();
          }}
          disabled={loading || observationsLoading}
        >
          {t("Refresh rates", "تحديث الأسعار")}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {!monitor && !observationsLoading && (
        <p className="notice">
          {t(
            "Provider observations are unavailable. Published agent rates are shown independently.",
            "أسعار المزود المرصودة غير متاحة. تُعرض أسعار الوكلاء المنشورة بشكل مستقل.",
          )}
        </p>
      )}
      <Grid
        label={t("Exchange rates", "أسعار الصرف")}
        empty={
          loading || observationsLoading
            ? <NpayLoader compact label={t("Loading rates…", "جارٍ تحميل الأسعار…")} />
            : t("No rates available", "لا توجد أسعار متاحة")
        }
        headers={[
          t("Currency pair", "زوج العملة"),
          t("Provider rate", "سعر المزود"),
          t("Provider expiry · Dubai", "انتهاء سعر المزود · دبي"),
          t("Provider result", "نتيجة المزود"),
          t("Published source", "مصدر السعر المنشور"),
          t("Published expiry · Dubai", "انتهاء السعر المنشور · دبي"),
          t("Published rate", "السعر المنشور"),
          t("Actions", "الإجراءات"),
        ]}
        rows={currencyPairs.map((currencyPair) => {
          const pair = publications.get(currencyPair),
            job = observations.get(currencyPair),
            rate = (
              job?.outcome === "ERROR" ? job.last_success_details : job?.details
            ) as { exchangeRate?: string; validUntil?: string | null } | null,
            p = pair?.publication,
            active =
              !!p?.active &&
              p.rate !== null &&
              p.source !== "WITHDRAWN" &&
              Date.parse(p.expiresAt ?? "") > now;
          return {
            key: currencyPair,
            cells: [
              currencyPair,
              <div key="provider">
                {rate?.exchangeRate ?? "—"}
                {job?.outcome === "ERROR" && rate?.exchangeRate && (
                  <small className="provider-rate-note">
                    {t("Last successful observation", "آخر رصد ناجح")}
                  </small>
                )}
              </div>,
              stamp(rate?.validUntil, locale),
              job?.code ?? "—",
              p?.source === "MANUAL"
                ? t("Manual", "يدوي")
                : p?.source === "PROVIDER"
                  ? "Finxplor"
                  : p?.source === "WITHDRAWN"
                    ? t("Withdrawn", "مسحوب")
                    : "—",
              stamp(p?.expiresAt, locale),
              pair ? (
                active ? (
                  <div key="agent-price" className="published-agent-rate">
                    <strong>{p?.rate}</strong>
                    <small>
                      {t("Shown to agents", "معروض للوكلاء")}
                    </small>
                  </div>
                ) : (
                  t("Unpublished", "غير منشور")
                )
              ) : (
                "—"
              ),
              pair ? (
                <button
                  key="manage"
                  onClick={() => {
                    setMessage("");
                    setEdit(pair);
                  }}
                >
                  {t("Manage rate", "إدارة السعر")}
                </button>
              ) : (
                "—"
              ),
            ],
          };
        })}
      />
      {edit && (
        <RateEditor
          pair={edit}
          close={() => setEdit(null)}
          saved={() => {
            setEdit(null);
            setMessage(t("Agent pricing updated.", "تم تحديث أسعار الوكلاء."));
            void refresh();
          }}
        />
      )}
    </section>
  );
}
