"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import styles from "./DateTime.module.css";

const DOW = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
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
const p2 = (n: number) => String(n).padStart(2, "0");

/** «2026-12-07» for a local date. */
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

/** «2026-12-07» → a local Date, or null. */
export function fromIsoDay(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getDate() === +m[3] && d.getMonth() === +m[2] - 1 ? d : null;
}

/** «2026-12-07» → «07/12/2026». */
export const dayText = (iso: string) => {
  const d = fromIsoDay(iso);
  return d
    ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`
    : "";
};

/** «7/12/2026», «07-12-2026» or «07.12.26» → «2026-12-07»; null if it is not a date. */
export function parseDayText(text: string): string | null {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(text.trim());
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const d = new Date(year, +m[2] - 1, +m[1]);
  return d.getDate() === +m[1] && d.getMonth() === +m[2] - 1 ? isoDay(d) : null;
}

/** «1730», «17.30», «9:30» or «17:30» → «17:30»; «» stays «»; null if it is not an hour. */
export function parseTimeText(text: string): string | null {
  const t = text.trim().replace(/[.,h]/, ":");
  if (!t) return "";
  const m = /^(\d{1,2}):?(\d{2})$/.exec(t);
  if (!m) return null;
  const [h, min] = [+m[1], +m[2]];
  return h < 24 && min < 60 ? `${p2(h)}:${p2(min)}` : null;
}

/** The weeks of a month, Monday first: null for the days of other months. */
function weeks(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7) cells.push(null);
  return cells;
}

/**
 * Design R5 A·05 «DatePicker»: dd/mm/aaaa, in Spanish, Monday first. The day
 * can be typed or picked in the calendar, and quick chips (Hoy, Mañana,
 * Sábado) set it in one touch. The value is «2026-12-07», or «» when empty.
 */
export function DatePicker({
  label,
  labelNote,
  value,
  onChange,
  min,
  max,
  quick = false,
  name,
  disabled = false,
  invalid = false,
}: {
  label: ReactNode;
  labelNote?: ReactNode;
  value: string;
  onChange: (iso: string) => void;
  /** «2026-12-07»: days before it cannot be picked. */
  min?: string;
  max?: string;
  /** Hoy · Mañana · Sábado. */
  quick?: boolean;
  name?: string;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(() => dayText(value));
  const [open, setOpen] = useState(false);
  const chosen = fromIsoDay(value);
  const [view, setView] = useState<[number, number]>(() => {
    const d = chosen ?? new Date();
    return [d.getFullYear(), d.getMonth()];
  });
  const root = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);

  // A value set from outside (a chip, a reset) shows in the field.
  useEffect(() => {
    if (
      parseDayText(text) !== (value || null) &&
      !(value === "" && text === "")
    ) {
      setText(dayText(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const allowed = (iso: string) => (!min || iso >= min) && (!max || iso <= max);
  const typed = text.trim() ? parseDayText(text) : "";
  const bad = typed === null || (typed !== "" && !allowed(typed));
  const help = bad
    ? typed && !allowed(typed)
      ? min && typed < min
        ? `Elige un día desde el ${dayText(min)}.`
        : `Elige un día hasta el ${dayText(max!)}.`
      : "Escribe la fecha como 07/12/2026."
    : "Escribe dd/mm/aaaa o elige en el calendario.";

  const set = (iso: string) => {
    setText(dayText(iso));
    onChange(iso);
  };
  const type = (t: string) => {
    setText(t);
    const iso = t.trim() ? parseDayText(t) : "";
    if (iso !== null && (iso === "" || allowed(iso))) onChange(iso);
  };
  const show = () => {
    const d = chosen ?? (min ? fromIsoDay(min) : null) ?? new Date();
    setView([d.getFullYear(), d.getMonth()]);
    setOpen(true);
  };
  const pick = (d: Date) => {
    set(isoDay(d));
    setOpen(false);
  };

  const today = new Date();
  const tomorrow = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + 1,
  );
  const saturday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + ((6 - today.getDay() + 7) % 7 || 7),
  );
  const chips: [string, Date][] = [
    ["Hoy", today],
    ["Mañana", tomorrow],
    ["Sábado", saturday],
  ];

  // Arrows move between days (a week up or down), as in a calendar.
  const onGridKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[
      e.key
    ];
    if (!step) return;
    e.preventDefault();
    const buttons = [
      ...(grid.current?.querySelectorAll<HTMLButtonElement>("button") ?? []),
    ];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[Math.max(0, Math.min(buttons.length - 1, at + step))]?.focus();
  };

  const [vy, vm] = view;
  const iso = typed && !bad ? typed : value;
  const weekday = fromIsoDay(iso);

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
      <label className={styles.label} htmlFor={id}>
        {label}
        {labelNote && <span className={styles.note}> {labelNote}</span>}
      </label>
      <div
        className={styles.control}
        data-invalid={bad || invalid || undefined}
      >
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Abrir calendario"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => (open ? setOpen(false) : show())}
        >
          <CalendarDays size={16} aria-hidden />
        </button>
        {weekday && <span className={styles.dow}>{DOW[weekday.getDay()]}</span>}
        <input
          id={id}
          name={name}
          className={styles.input}
          inputMode="numeric"
          placeholder="dd/mm/aaaa"
          autoComplete="off"
          value={text}
          disabled={disabled}
          aria-invalid={bad || invalid || undefined}
          aria-describedby={`${id}-h`}
          onChange={(e) => type(e.target.value)}
          onBlur={() => typed && !bad && setText(dayText(typed))}
        />
      </div>
      <span id={`${id}-h`} className={bad ? styles.error : styles.help}>
        {help}
      </span>
      {quick && (
        <div className={styles.chips}>
          {chips.map(([l, d]) => (
            <button
              key={l}
              type="button"
              className={styles.chip}
              aria-pressed={value === isoDay(d)}
              disabled={disabled || !allowed(isoDay(d))}
              onClick={() => set(isoDay(d))}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      {open && (
        <div className={styles.pop} role="dialog" aria-label="Calendario">
          <div className={styles.calHead}>
            <button
              type="button"
              className={styles.nav}
              aria-label="Mes anterior"
              onClick={() => setView(vm === 0 ? [vy - 1, 11] : [vy, vm - 1])}
            >
              <ChevronLeft size={16} aria-hidden />
            </button>
            <strong>
              {MONTHS[vm].charAt(0).toUpperCase() + MONTHS[vm].slice(1)} {vy}
            </strong>
            <button
              type="button"
              className={styles.nav}
              aria-label="Mes siguiente"
              onClick={() => setView(vm === 11 ? [vy + 1, 0] : [vy, vm + 1])}
            >
              <ChevronRight size={16} aria-hidden />
            </button>
          </div>
          <div className={styles.dows} aria-hidden>
            {["L", "M", "X", "J", "V", "S", "D"].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div ref={grid} className={styles.days} onKeyDown={onGridKey}>
            {weeks(vy, vm).map((d, i) =>
              d ? (
                <button
                  key={i}
                  type="button"
                  className={styles.day}
                  aria-pressed={value === isoDay(d)}
                  aria-label={`${DOW[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`}
                  data-today={isoDay(d) === isoDay(today) || undefined}
                  disabled={!allowed(isoDay(d))}
                  onClick={() => pick(d)}
                >
                  {d.getDate()}
                </button>
              ) : (
                <span key={i} />
              ),
            )}
          </div>
          {min && min >= isoDay(today) && (
            <p className={styles.calFoot}>
              Los días pasados no se pueden elegir.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Design R5 A·05 «TimeField»: 24 h. Takes «1730», «17.30» or «17:30» and
 * writes 17:30. With `allDay`, a «Todo el día» chip empties the hour. The
 * value is «17:30», or «» when there is none.
 */
export function TimeField({
  label,
  labelNote,
  value,
  onChange,
  quick,
  allDay = false,
  name,
  disabled = false,
  error,
}: {
  label: ReactNode;
  labelNote?: ReactNode;
  value: string;
  onChange: (time: string) => void;
  /** Usual hours as chips: «10:00», «17:30»… */
  quick?: readonly string[];
  /** A «Todo el día» chip that leaves the hour empty. */
  allDay?: boolean;
  name?: string;
  disabled?: boolean;
  /** An error of the form (e.g. «Cierra antes de abrir»). */
  error?: string;
}) {
  const id = useId();
  const [text, setText] = useState(value);

  useEffect(() => {
    if (parseTimeText(text) !== value) setText(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const parsed = parseTimeText(text);
  const bad = parsed === null;
  const set = (t: string) => {
    setText(t);
    onChange(t);
  };

  return (
    <div className={styles.root}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {labelNote && <span className={styles.note}> {labelNote}</span>}
      </label>
      <div
        className={styles.control}
        data-invalid={bad || Boolean(error) || undefined}
      >
        <Clock size={16} aria-hidden className={styles.icon} />
        <input
          id={id}
          name={name}
          className={styles.input}
          inputMode="numeric"
          placeholder="hh:mm"
          autoComplete="off"
          maxLength={5}
          value={text}
          disabled={disabled}
          aria-invalid={bad || Boolean(error) || undefined}
          aria-describedby={`${id}-h`}
          onChange={(e) => {
            setText(e.target.value);
            const t = parseTimeText(e.target.value);
            if (t !== null) onChange(t);
          }}
          onBlur={() => parsed && setText(parsed)}
        />
      </div>
      <span
        id={`${id}-h`}
        className={bad || error ? styles.error : styles.help}
      >
        {bad
          ? "Escribe la hora en 24 h, por ejemplo 17:30."
          : (error ?? "Formato 24 h")}
      </span>
      {(allDay || quick?.length) && (
        <div className={styles.chips}>
          {allDay && (
            <button
              type="button"
              className={styles.chip}
              aria-pressed={value === ""}
              disabled={disabled}
              onClick={() => set("")}
            >
              Todo el día
            </button>
          )}
          {quick?.map((t) => (
            <button
              key={t}
              type="button"
              className={styles.chip}
              aria-pressed={value === t}
              disabled={disabled}
              onClick={() => set(t)}
            >
              {t}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
