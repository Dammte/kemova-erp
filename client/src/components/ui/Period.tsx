"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  CalendarRange,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import styles from "./Period.module.css";

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
const SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sept",
  "oct",
  "nov",
  "dic",
];
const p2 = (n: number) => String(n).padStart(2, "0");

/** «2026-12» for a local date. */
export const isoMonth = (d: Date) =>
  `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;

/** «2026-12» → «Diciembre 2026». */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const name = MONTHS[m - 1] ?? "";
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}

/** «2026-12» moved by n months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return isoMonth(new Date(y, m - 1 + n, 1));
}

/** «2026-10» … «2026-12» → «01/10/2026 – 31/12/2026». */
export function monthsRange(from: string, to: string): string {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  const last = new Date(ty, tm, 0).getDate();
  return `01/${p2(fm)}/${fy} – ${p2(last)}/${p2(tm)}/${ty}`;
}

/** Clicking anywhere else closes a popover. */
function useAway(open: boolean, close: () => void) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open, close]);
  return root;
}

/** The twelve months of a year, for MonthPicker and the custom period. */
function MonthGrid({
  value,
  min,
  max,
  onPick,
}: {
  value: string;
  min?: string;
  max?: string;
  onPick: (month: string) => void;
}) {
  const [year, setYear] = useState(() =>
    Number((value || isoMonth(new Date())).slice(0, 4)),
  );
  const current = isoMonth(new Date());
  return (
    <div className={styles.grid}>
      <div className={styles.head}>
        <button
          type="button"
          className={styles.nav}
          aria-label="Año anterior"
          disabled={Boolean(min) && year <= Number(min!.slice(0, 4))}
          onClick={() => setYear((y) => y - 1)}
        >
          <ChevronLeft size={16} aria-hidden />
        </button>
        <strong>{year}</strong>
        <button
          type="button"
          className={styles.nav}
          aria-label="Año siguiente"
          disabled={Boolean(max) && year >= Number(max!.slice(0, 4))}
          onClick={() => setYear((y) => y + 1)}
        >
          <ChevronRight size={16} aria-hidden />
        </button>
      </div>
      <div className={styles.months}>
        {SHORT.map((s, i) => {
          const m = `${year}-${p2(i + 1)}`;
          return (
            <button
              key={m}
              type="button"
              className={styles.month}
              aria-pressed={m === value}
              aria-label={monthLabel(m)}
              data-current={m === current || undefined}
              disabled={
                (Boolean(min) && m < min!) || (Boolean(max) && m > max!)
              }
              onClick={() => onPick(m)}
            >
              {s}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Design R5 A·05 «MonthPicker»: a button with the month («Diciembre 2026»)
 * that opens the twelve months of a year. The month in course has a border,
 * the chosen one is filled; months after `max` cannot be chosen.
 */
export function MonthPicker({
  label,
  hideLabel = false,
  value,
  onChange,
  min,
  max,
}: {
  label: ReactNode;
  hideLabel?: boolean;
  /** «2026-12». */
  value: string;
  onChange: (month: string) => void;
  min?: string;
  max?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useAway(open, () => setOpen(false));
  return (
    <div
      ref={root}
      className={styles.root}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <span id={`${id}-l`} className={hideLabel ? styles.srOnly : styles.label}>
        {label}
      </span>
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={`${id}-l ${id}-v`}
        onClick={() => setOpen((o) => !o)}
      >
        <CalendarRange size={16} aria-hidden className={styles.icon} />
        <span id={`${id}-v`} className={styles.value}>
          {monthLabel(value)}
        </span>
        <ChevronDown size={16} aria-hidden className={styles.chevron} />
      </button>
      {open && (
        <div className={styles.pop} role="dialog" aria-label="Elegir mes">
          <MonthGrid
            value={value}
            min={min}
            max={max}
            onPick={(m) => {
              onChange(m);
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

export interface Period {
  /** «2026-01». */
  from: string;
  /** «2026-12». */
  to: string;
}

/** The usual periods, ending no later than `now` (this month). */
export function periodPresets(now: string): [string, Period][] {
  const year = now.slice(0, 4);
  const month = Number(now.slice(5));
  const quarter = `${year}-${p2(Math.floor((month - 1) / 3) * 3 + 1)}`;
  return [
    ["Este mes", { from: now, to: now }],
    ["Mes anterior", { from: addMonths(now, -1), to: addMonths(now, -1) }],
    ["Este trimestre", { from: quarter, to: now }],
    ["Este año", { from: `${year}-01`, to: now }],
  ];
}

/**
 * Design R5 A·05 «PeriodPicker»: in the page header, at the right of the
 * title. The button says the period and its dates; the list offers this
 * month, last month, this quarter, this year or a custom range of months.
 */
export function PeriodPicker({
  label = "Periodo",
  value,
  onChange,
  max,
}: {
  label?: string;
  value: Period;
  onChange: (period: Period) => void;
  /** The last month that can be chosen; this month by default. */
  max?: string;
}) {
  const id = useId();
  const now = max ?? isoMonth(new Date());
  const presets = periodPresets(now);
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState<"from" | "to" | null>(null);
  const root = useAway(open, () => {
    setOpen(false);
    setCustom(null);
  });
  const preset = presets.find(
    ([, p]) => p.from === value.from && p.to === value.to,
  );
  const isCustom = !preset;
  const shown =
    value.from === value.to
      ? monthLabel(value.from)
      : monthsRange(value.from, value.to);
  const text = preset
    ? `${preset[0]} · ${monthsRange(value.from, value.to)}`
    : shown;

  return (
    <div
      ref={root}
      className={styles.root}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          setCustom(null);
        }
      }}
    >
      <span id={`${id}-l`} className={styles.srOnly}>
        {label}
      </span>
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${id}-l ${id}-v`}
        onClick={() => setOpen((o) => !o)}
      >
        <CalendarRange size={16} aria-hidden className={styles.icon} />
        <span id={`${id}-v`} className={styles.value}>
          {text}
        </span>
        <ChevronDown size={16} aria-hidden className={styles.chevron} />
      </button>
      {open && (
        <div className={`${styles.pop} ${styles.popWide}`}>
          <div role="listbox" aria-label={label}>
            {presets.map(([l, p]) => {
              const on = preset?.[0] === l;
              return (
                <div
                  key={l}
                  role="option"
                  aria-selected={on}
                  tabIndex={0}
                  className={styles.option}
                  onClick={() => {
                    onChange(p);
                    setOpen(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onChange(p);
                      setOpen(false);
                    }
                  }}
                >
                  <span className={styles.optText}>{l}</span>
                  <span className={styles.optRange}>
                    {monthsRange(p.from, p.to)}
                  </span>
                  <Check size={16} aria-hidden className={styles.check} />
                </div>
              );
            })}
            <div
              role="option"
              aria-selected={isCustom}
              tabIndex={0}
              className={styles.option}
              onClick={() => setCustom("from")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setCustom("from");
                }
              }}
            >
              <span className={styles.optText}>Personalizado</span>
              <span className={styles.optRange}>
                Elige mes de inicio y de fin
              </span>
              <Check size={16} aria-hidden className={styles.check} />
            </div>
          </div>
          {(custom || isCustom) && (
            <div className={styles.custom}>
              <div className={styles.ends}>
                <button
                  type="button"
                  className={styles.end}
                  aria-pressed={custom === "from"}
                  onClick={() => setCustom("from")}
                >
                  <span>Desde</span>
                  <strong>{monthLabel(value.from)}</strong>
                </button>
                <button
                  type="button"
                  className={styles.end}
                  aria-pressed={custom === "to"}
                  onClick={() => setCustom("to")}
                >
                  <span>Hasta</span>
                  <strong>{monthLabel(value.to)}</strong>
                </button>
              </div>
              {custom && (
                <MonthGrid
                  key={custom}
                  value={custom === "from" ? value.from : value.to}
                  min={custom === "to" ? value.from : undefined}
                  max={custom === "from" ? value.to : now}
                  onPick={(m) => {
                    if (custom === "from") {
                      onChange({ from: m, to: value.to });
                      setCustom("to");
                    } else {
                      onChange({ from: value.from, to: m });
                      setCustom(null);
                      setOpen(false);
                    }
                  }}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
