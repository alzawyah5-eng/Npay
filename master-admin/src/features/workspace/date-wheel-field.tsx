"use client";

import { useMemo, useState } from "react";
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

const months = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const parseDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match
    ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
    : null;
};
const monthDays = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();
const formatDate = (year: number, month: number, day: number) =>
  `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;

export function DateWheelField({
  value, onChange, min, max, required, name, ariaLabel = "Choose date",
}: Props) {
  const [open, setOpen] = useState(false);
  const current = parseDate(value) ?? parseDate(min ?? "") ?? {
    year: new Date().getFullYear(), month: new Date().getMonth() + 1, day: new Date().getDate(),
  };
  const years = useMemo(() => {
    const minYear = parseDate(min ?? "")?.year ?? current.year - 100;
    const maxYear = parseDate(max ?? "")?.year ?? current.year + 30;
    return Array.from({ length: Math.max(1, maxYear - minYear + 1) }, (_, i) => minYear + i);
  }, [min, max, current.year]);
  const change = (year: number, month: number, day: number) => {
    const adjustedDay = Math.min(day, monthDays(year, month));
    const next = formatDate(year, month, adjustedDay);
    if ((!min || next >= min) && (!max || next <= max)) onChange(next);
  };
  const shown = value
    ? new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`))
    : "";

  return (
    <span className="date-wheel-field">
      <input
        type="text"
        value={shown}
        placeholder="Choose date"
        aria-label={ariaLabel}
        data-date-wheel="true"
        required={required}
        readOnly
        onClick={() => setOpen((state) => !state)}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen((state) => !state); } }}
      />
      {name && <input type="hidden" name={name} value={value} />}
      <button type="button" className="date-wheel-trigger" aria-label={ariaLabel} aria-expanded={open} onClick={() => setOpen((state) => !state)}><Icon name="calendar" /></button>
      {open && (
        <div className="date-wheel-popover" role="group" aria-label={ariaLabel}>
          <div className="date-wheel-columns">
            <div className="date-wheel-column">Day
              <select size={5} aria-label="Day" value={current.day} onChange={(event) => change(current.year, current.month, Number(event.target.value))}>
                {Array.from({ length: monthDays(current.year, current.month) }, (_, i) => i + 1).map((day) => <option key={day} value={day}>{day}</option>)}
              </select>
            </div>
            <div className="date-wheel-column">Month
              <select size={5} aria-label="Month" value={current.month} onChange={(event) => change(current.year, Number(event.target.value), current.day)}>
                {months.map((month, i) => <option key={month} value={i + 1}>{month}</option>)}
              </select>
            </div>
            <div className="date-wheel-column">Year
              <select size={5} aria-label="Year" value={current.year} onChange={(event) => change(Number(event.target.value), current.month, current.day)}>
                {years.map((year) => <option key={year} value={year}>{year}</option>)}
              </select>
            </div>
          </div>
          <button type="button" className="date-wheel-done" onClick={() => setOpen(false)}>Done</button>
        </div>
      )}
    </span>
  );
}
