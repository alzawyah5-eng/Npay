"use client";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { translated } from "./labels";
import { useLanguage } from "./language";
import Image from "next/image";
import { NpayLoader } from "./npay-loader";

const paths = {
  refresh:
    "M3 10a9 9 0 0 1 15-5l2 2 M20 3v5h-5 M21 14a9 9 0 0 1-15 5l-2-2 M4 21v-5h5",
  audit: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6m-6 4h6",
  arrow: "M5 12h14 M14 7l5 5-5 5",
  chevron: "M9 6l6 6-6 6",
  down: "M6 9l6 6 6-6",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  menu: "M3 6h18M3 12h18M3 18h18",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 1 0 0 18 M12 7v5l3 2",
  logout: "M10 4H4v16h6 M8 12h12m-4-4 4 4-4 4",
  search: "M17 17l4 4 M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13",
  calendar: "M3 6h18v15H3z M7 3v6m10-6v6 M3 11h18",
  download: "M12 3v12m-5-5 5 5 5-5 M4 16v4h16v-4",
  inbox: "M3 14l3-9h12l3 9v6H3z M3 14h5l2 3h4l2-3h5",
  check: "M4 12l5 5L20 6",
  alert: "M12 3l10 17H2z M12 9v4m0 3v.1",
  layers: "M12 3l10 5-10 5L2 8z M3 12l9 5 9-5 M3 16l9 5 9-5",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12 M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
};

const operationArtwork = {
  bell: "notifications",
  overview: "home",
  home: "home",
  customer: "customer",
  customers: "customers",
  frontId: "emirates_id_front",
  backId: "emirates_id_back",
  rescan: "scan_again",
  gallery: "gallery",
  profile: "profile",
  attachment: "attachments",
  accountDetails: "account_details",
  privacy: "privacy_policy",
  terms: "terms_conditions",
  deleteAccount: "delete_account",
  guidedPractice: "guide_practice",
  reconciliation: "reconciliation",
  commissions: "commission",
  reports: "report",
  globe: "language",
  wallets: "agent_wallet",
  topups: "receive_money",
  kyc: "kyc_verification",
  transfers: "transactions",
  pricing: "exchange_rate",
  staff: "security",
  agents: "add_customer",
  contactSupport: "customer_support",
};

export type IconName = keyof typeof paths | keyof typeof operationArtwork;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  if (name in operationArtwork) {
    const file = operationArtwork[name as keyof typeof operationArtwork];
    const style = {
      width: size + 6,
      height: size + 6,
      "--icon-light": 'url("/branding/operations/light_theme/' + file + '.webp")',
      "--icon-dark": 'url("/branding/operations/dark_theme/' + file + '.webp")',
    } as CSSProperties;
    return <span aria-hidden="true" className="operation-icon" style={style} />;
  }
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name as keyof typeof paths]} />
    </svg>
  );
}
export function Brand() {
  return (
    <span className="brand">
      <Image
        src="/branding/npay-agent-logo.svg"
        alt="Npay Agent"
        width={135}
        height={48}
        unoptimized
      />
    </span>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: string;
}) {
  const { locale } = useLanguage();
  return (
    <span className={"badge " + tone}>
      <i />
      {typeof children === "string" ? translated(children, locale) : children}
    </span>
  );
}
export function Modal({
  title,
  close,
  children,
  className,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    { t } = useLanguage();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className ? `detail-dialog ${className}` : "detail-dialog"}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label={title}
    >
      <div className="dialog-heading">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label={t("Close", "إغلاق")}
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function SectionLoading() {
  const { t } = useLanguage();
  return (
    <div className="section-loading" role="status">
      <NpayLoader label="" />
      {t("Loading workspace…", "جارٍ تحميل مساحة العمل…")}
    </div>
  );
}
export function Empty({
  title,
  children,
}: {
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name="inbox" size={23} />
      </span>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}
export function Metric({
  label,
  value,
  note,
  icon,
}: {
  label: string;
  value: ReactNode;
  note: string;
  icon: IconName;
}) {
  return (
    <article className="metric">
      <div className="metric-top">
        <span>{label}</span>
        <i>
          <Icon name={icon} />
        </i>
      </div>
      <strong>
        <bdi>{value}</bdi>
      </strong>
      <small>{note}</small>
    </article>
  );
}
export function DataList({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="data-list">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>
            <bdi>{v ?? "—"}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}
export type TableRow = {
  key: string;
  cells: ReactNode[];
  match?: string;
  status?: string;
  time?: string;
  open?: () => void;
};
export function Grid({
  headers,
  rows,
  empty,
  filter = false,
  limit = 8,
  label,
}: {
  headers: string[];
  rows: TableRow[];
  empty: ReactNode;
  filter?: boolean;
  limit?: number;
  label: string;
}) {
  const { t } = useLanguage();
  const [search, setSearch] = useState(""),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(0),
    [oldest, setOldest] = useState(false);
  const searchEditIntent = useRef(false);
  useEffect(() => {
    if (!filter) return;
    const args = new URLSearchParams(location.hash.split("?")[1]);
    setStatus(args.get("status") ?? "");
    setOldest(args.get("order") === "old");
  }, [filter]);
  function saveFilter(key: string, value: string) {
    const [view, query = ""] = location.hash.slice(1).split("?");
    const args = new URLSearchParams(query);
    if (value) args.set(key, value);
    else args.delete(key);
    history.replaceState(
      null,
      "",
      "#" + view + (args.size ? "?" + args.toString() : ""),
    );
  }
  const filtered = rows.filter(
    (r) =>
      (!status || r.status === status) &&
      (!search ||
        (r.match ?? r.key).toLowerCase().includes(search.trim().toLowerCase())),
  );
  const ordered = rows.some((r) => r.time)
      ? [...filtered].sort(
          (a, b) =>
            (oldest ? 1 : -1) *
            ((a.time ?? "").localeCompare(b.time ?? "") ||
              a.key.localeCompare(b.key)),
        )
      : filtered,
    pages = Math.max(1, Math.ceil(ordered.length / limit)),
    index = Math.min(page, pages - 1);
  const options = Array.from(
    new Set(rows.map((r) => r.status).filter((s): s is string => !!s)),
  );
  return (
    <>
      {filter && (
        <div className="filters">
          <label className="searchbox">
            <Icon name="search" />
            <input
              type="search"
              name={`npay-search-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              data-1p-ignore="true"
              data-lpignore="true"
              data-bwignore="true"
              aria-label={t("Search records", "البحث في السجلات")}
              placeholder={t("Search records…", "ابحث في السجلات…")}
              value={search}
              onKeyDown={(e) => {
                if (e.key.length === 1 || e.key === "Backspace" || e.key === "Delete") {
                  searchEditIntent.current = true;
                }
              }}
              onPaste={() => { searchEditIntent.current = true; }}
              onDrop={() => { searchEditIntent.current = true; }}
              onChange={(e) => {
                const next = e.currentTarget.value;
                if (next.includes("@") && !searchEditIntent.current) {
                  e.currentTarget.value = search;
                  return;
                }
                searchEditIntent.current = false;
                setSearch(next);
                setPage(0);
              }}
            />
          </label>
          {options.length > 0 && (
            <select
              aria-label={t("Status filter", "تصفية الحالة")}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                saveFilter("status", e.target.value);
                setPage(0);
              }}
            >
              <option value="">{t("All statuses", "جميع الحالات")}</option>
              {options.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          )}
          {rows.some((r) => r.time) && (
            <select
              aria-label={t("Sort order", "ترتيب العرض")}
              value={oldest ? "old" : "new"}
              onChange={(e) => {
                setOldest(e.target.value === "old");
                saveFilter("order", e.target.value);
                setPage(0);
              }}
            >
              <option value="new">{t("Newest first", "الأحدث أولاً")}</option>
              <option value="old">{t("Oldest first", "الأقدم أولاً")}</option>
            </select>
          )}
        </div>
      )}
      {ordered.length ? (
        <div
          className="table-wrap"
          role="region"
          aria-label={label}
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                {headers.map((h, i) => (
                  <th key={i} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ordered.slice(index * limit, (index + 1) * limit).map((r) => (
                <tr key={r.key}>
                  {r.cells.map((v, i) => (
                    <td key={i}>
                      {i === 0 && r.open ? (
                        <button
                          type="button"
                          className="textlink"
                          onClick={r.open}
                        >
                          {v}
                        </button>
                      ) : (
                        v
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title={
            search || status
              ? t("No matching records", "لا توجد سجلات مطابقة")
              : empty
          }
        />
      )}
      {pages > 1 && (
        <div className="pagination">
          <button disabled={!index} onClick={() => setPage(index - 1)}>
            {t("Previous", "السابق")}
          </button>
          <span>
            {index + 1} / {pages}
          </span>
          <button
            disabled={index === pages - 1}
            onClick={() => setPage(index + 1)}
          >
            {t("Next", "التالي")}
          </button>
        </div>
      )}
    </>
  );
}
