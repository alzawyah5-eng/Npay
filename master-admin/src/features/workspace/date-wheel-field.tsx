"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "./language";
import { Icon } from "./ui";

type Props = {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  name?: string;
  ariaLabel?: string;
};

const rowHeight = 40;
const iso = (year: number, month: number, day: number) =>
  [year, month, day]
    .map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");
const daysIn = (year: number, month: number) =>
  new Date(year, month, 0).getDate();

function Wheel({
  label,
  value,
  low,
  high,
  change,
  names,
  circular = false,
}: {
  label: string;
  value: number;
  low: number;
  high: number;
  change: (n: number) => void;
  names?: string[];
  circular?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const count = high - low + 1;
  const loop = circular && count > 1;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const align = () => {
      const index = Math.round(node.scrollTop / rowHeight);
      const target = (loop ? count : 0) + value - low;
      if (index !== target) node.scrollTop = target * rowHeight;
    };
    align();
    // The dialog becomes measurable after it opens.
    const observer = new ResizeObserver(align);
    observer.observe(node);
    return () => observer.disconnect();
  }, [value, low, count, loop]);
  return (
    <div>
      <div className="wheel-label">{label}</div>
      <div
        className="wheel-track"
        ref={ref}
        tabIndex={0}
        role="spinbutton"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={low}
        aria-valuemax={high}
        aria-valuetext={names?.[value - 1] ?? String(value)}
        onScroll={(event) => {
          const node = event.currentTarget;
          const index = Math.round(node.scrollTop / rowHeight);
          const n = low + (loop ? index % count : index);
          if (loop && (index < count || index >= 2 * count)) {
            node.scrollTop += (count + (index % count) - index) * rowHeight;
          }
          if (n !== value && n >= low && n <= high) change(n);
        }}
        onKeyDown={(event) => {
          const next = {
            ArrowUp: value - 1,
            ArrowDown: value + 1,
            Home: low,
            End: high,
          }[event.key];
          if (next !== undefined) {
            event.preventDefault();
            change(
              loop
                ? low + ((next - low + count) % count)
                : Math.min(high, Math.max(low, next)),
            );
          }
        }}
      >
        {Array.from(
          { length: count * (loop ? 3 : 1) },
          (_, i) => low + (i % count),
        ).map((n, index) => (
          <div
            key={index}
            aria-hidden="true"
            className={n === value ? "wheel-choice selected" : "wheel-choice"}
            onClick={() => change(n)}
          >
            {names?.[n - 1] ?? n}
          </div>
        ))}
      </div>
    </div>
  );
}

export function DateWheelField({
  value,
  onChange,
  min,
  max,
  required,
  name,
  ariaLabel,
}: Props) {
  const { locale, t } = useLanguage();
  const [draft, setDraft] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const open = !!draft;
  useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  const today = new Date();
  const initial =
    value ||
    min ||
    iso(today.getFullYear(), today.getMonth() + 1, today.getDate());
  const lowYear = min
    ? Number(min.slice(0, 4))
    : Math.min(today.getFullYear(), Number(initial.slice(0, 4))) - 100;
  const highYear = max
    ? Number(max.slice(0, 4))
    : Math.max(today.getFullYear(), Number(initial.slice(0, 4))) + 30;
  const bound = (date: string) =>
    min && date < min ? min : max && date > max ? max : date;
  const [year, month, day] = (draft || bound(initial)).split("-").map(Number);
  const prefix = iso(year, month, day);
  const lowMonth = min?.startsWith(prefix.slice(0, 4))
    ? Number(min.slice(5, 7))
    : 1;
  const highMonth = max?.startsWith(prefix.slice(0, 4))
    ? Number(max.slice(5, 7))
    : 12;
  const lowDay = min?.startsWith(prefix.slice(0, 7)) ? Number(min.slice(8)) : 1;
  const highDay = max?.startsWith(prefix.slice(0, 7))
    ? Number(max.slice(8))
    : daysIn(year, month);
  const update = (y: number, m: number, d: number) =>
    setDraft(bound(iso(y, m, Math.min(d, daysIn(y, m)))));
  const months = Array.from({ length: 12 }, (_, i) =>
    new Date(2024, i, 1).toLocaleString(locale, { month: "long" }),
  );
  const label = ariaLabel || t("Choose date", "اختر التاريخ");
  const close = () => dialog.current?.close();

  return (
    <span className="date-wheel-field">
      <button
        ref={trigger}
        type="button"
        className="date-wheel-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-date-wheel="true"
        onClick={() => setDraft(bound(initial))}
      >
        {value
          ? new Date(value + "T00:00:00Z").toLocaleDateString(locale, {
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            })
          : t("Choose date", "اختر التاريخ")}
        <Icon name="calendar" />
      </button>
      {name && (
        <input type="hidden" name={name} required={required} value={value} />
      )}
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="date-wheel-dialog"
            aria-label={label}
            onClose={() => {
              setDraft("");
              trigger.current?.focus();
            }}
          >
            <h3>{label}</h3>
            <div className="date-wheel-columns">
              <Wheel
                circular
                label={t("Day", "اليوم")}
                value={day}
                low={lowDay}
                high={highDay}
                change={(n) => update(year, month, n)}
              />
              <Wheel
                circular
                label={t("Month", "الشهر")}
                value={month}
                low={lowMonth}
                high={highMonth}
                names={months}
                change={(n) => update(year, n, day)}
              />
              <Wheel
                label={t("Year", "السنة")}
                value={year}
                low={lowYear}
                high={highYear}
                change={(n) => update(n, month, day)}
              />
            </div>
            <div className="date-wheel-actions">
              <button type="button" onClick={close}>
                {t("Cancel", "إلغاء")}
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  onChange(draft);
                  close();
                }}
              >
                {t("Done", "تم")}
              </button>
            </div>
          </dialog>,
          document.body,
        )}
    </span>
  );
}
