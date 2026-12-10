"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { matches } from "./Combobox";
import styles from "./Select.module.css";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** Grey text at the right («8 órdenes»). */
  meta?: string;
}

/** With more options than this, the list opens with a search box. */
const SEARCH_FROM = 8;

/**
 * Design R5 A·03 «Select»: the app's own list instead of the browser's.
 * A button that opens a listbox; with more than 8 options it adds a search.
 * Arrows, Intro, Esc and Inicio/Fin; a letter jumps to the first option
 * starting with it.
 */
export function Select<T extends string>({
  label,
  hideLabel = false,
  help,
  options,
  value,
  onChange,
  placeholder = "Elige…",
  searchPlaceholder = "Buscar",
  disabled = false,
  invalid = false,
  className,
}: {
  label: ReactNode;
  /** The label is only read by screen readers (a filter in a toolbar). */
  hideLabel?: boolean;
  help?: ReactNode;
  options: readonly SelectOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const searchable = options.length > SEARCH_FROM;

  const shown = useMemo(
    () =>
      searchable && query.trim()
        ? options.filter((o) => matches(o.label, query))
        : options,
    [options, query, searchable],
  );
  const chosen = options.find((o) => o.value === value) ?? null;
  const optionId = (i: number) => `${id}-o${i}`;

  // Clicking anywhere else closes it.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  // The active option stays in view.
  useEffect(() => {
    if (!open) return;
    document
      .getElementById(optionId(active))
      ?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active]);

  const show = () => {
    if (disabled) return;
    setQuery("");
    setActive(Math.max(0, chosen ? options.indexOf(chosen) : 0));
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const pick = (o: SelectOption<T> | undefined) => {
    if (!o) return;
    onChange(o.value);
    close();
  };

  const onKey = (e: KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    const last = shown.length - 1;
    const move = (i: number) => {
      e.preventDefault();
      setActive(Math.max(0, Math.min(last, i)));
    };
    if (e.key === "ArrowDown") move(active + 1);
    else if (e.key === "ArrowUp") move(active - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(last);
    else if (e.key === "Enter") {
      e.preventDefault();
      pick(shown[active]);
    } else if (e.key === "Escape") {
      // Only the list closes: a dialog around it stays open.
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (!searchable && e.key.length === 1 && /\S/.test(e.key)) {
      const letter = e.key.toLowerCase();
      const at = shown.findIndex(
        (o, i) => i > active && o.label.toLowerCase().startsWith(letter),
      );
      const from =
        at >= 0
          ? at
          : shown.findIndex((o) => o.label.toLowerCase().startsWith(letter));
      if (from >= 0) move(from);
    }
  };

  return (
    <div
      ref={root}
      className={`${styles.root} ${className ?? ""}`}
      onKeyDown={onKey}
    >
      <span id={`${id}-l`} className={hideLabel ? styles.srOnly : styles.label}>
        {label}
      </span>
      <button
        ref={button}
        type="button"
        role="combobox"
        className={styles.trigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-labelledby={`${id}-l`}
        aria-activedescendant={
          open && !searchable && shown.length ? optionId(active) : undefined
        }
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
      >
        <span className={chosen ? styles.value : styles.placeholder}>
          {chosen ? chosen.label : placeholder}
        </span>
        <ChevronDown
          size={16}
          aria-hidden
          className={styles.chevron}
          data-open={open || undefined}
        />
      </button>
      {help && <p className={styles.help}>{help}</p>}
      {open && (
        <div className={styles.pop}>
          {searchable && (
            <div className={styles.search}>
              <Search size={16} aria-hidden />
              <input
                autoFocus
                aria-label="Buscar en la lista"
                aria-controls={`${id}-list`}
                aria-activedescendant={
                  shown.length ? optionId(active) : undefined
                }
                placeholder={searchPlaceholder}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
              />
            </div>
          )}
          <div
            id={`${id}-list`}
            role="listbox"
            aria-labelledby={`${id}-l`}
            className={styles.list}
          >
            {shown.map((o, i) => (
              <div
                key={o.value}
                id={optionId(i)}
                role="option"
                aria-selected={o.value === value}
                data-active={i === active || undefined}
                className={styles.option}
                onPointerMove={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
              >
                <span className={styles.text}>{o.label}</span>
                {o.meta && <span className={styles.meta}>{o.meta}</span>}
                <Check size={16} aria-hidden className={styles.check} />
              </div>
            ))}
            {shown.length === 0 && (
              <p className={styles.none}>Nada con «{query.trim()}».</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
