"use client";

import {
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Search } from "lucide-react";
import styles from "./Combobox.module.css";

/** One row of the list. */
export interface ComboboxItem {
  id: string;
  /** The name; the part that matches what was typed is highlighted. */
  label: string;
  /** Quality or type, as a small chip after the name. */
  chip?: string;
  /** SKU, phone or reference, in monospace. */
  mono?: string;
  /** Grey text after the name. */
  meta?: string;
  /** Right-hand column: stock, price, number of orders. */
  right?: string;
  /** «warning» paints the right column amber (no stock, money owed). */
  rightTone?: "warning";
}

export interface ComboboxGroup {
  label: string;
  items: ComboboxItem[];
}

/** «Pantalla» and «pantalla», «Batería» and «bateria» match alike. */
export const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** The words typed, folded: each one must appear somewhere in the item. */
export const words = (query: string) =>
  fold(query).split(/\s+/).filter(Boolean);

/** Whether every typed word appears in `haystack`, ignoring accents and case. */
export const matches = (haystack: string, query: string) => {
  const hay = fold(haystack);
  return words(query).every((w) => hay.includes(w));
};

/** The label split around the first typed word found in it. */
function highlight(label: string, query: string): ReactNode {
  const folded = label
    .split("")
    .map((ch) => fold(ch))
    .join("");
  for (const w of words(query)) {
    const at = folded.indexOf(w);
    if (at >= 0 && folded.length === label.length) {
      return (
        <>
          {label.slice(0, at)}
          <mark className={styles.mark}>{label.slice(at, at + w.length)}</mark>
          {label.slice(at + w.length)}
        </>
      );
    }
  }
  return label;
}

/** The accessible name of a row: what is read, in the order it is seen. */
const rowName = (item: ComboboxItem) =>
  [item.label, item.chip, item.mono, item.meta, item.right]
    .filter(Boolean)
    .join(" · ");

/**
 * Design R5 A·06: one search field for parts, models, clients, services and
 * suppliers. On focus with nothing typed it shows the suggested groups; while
 * typing, the matching ones. ↑ ↓ move, Intro picks, Esc closes. In «multi»
 * mode the field empties after each pick and keeps the focus, to add more.
 */
export function Combobox({
  label,
  placeholder,
  help,
  groups,
  onSelect,
  verb = "elegir",
  multi = false,
  disabled = false,
  noResults,
}: {
  label: string;
  placeholder?: string;
  help?: string;
  /** The groups to show for what is typed; empty groups are left out. */
  groups: (query: string) => ComboboxGroup[];
  onSelect: (item: ComboboxItem) => void;
  /** The verb of the Intro hint: «añadir» or «elegir». */
  verb?: string;
  multi?: boolean;
  disabled?: boolean;
  /** With text and no rows: what to say and, optionally, what to offer. */
  noResults?: {
    text: (query: string) => string;
    action?: { label: (query: string) => string; run: (query: string) => void };
  };
}) {
  const id = useId();
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const shown = useMemo(
    () => (open ? groups(query).filter((g) => g.items.length > 0) : []),
    [open, query, groups],
  );
  const flat = useMemo(() => shown.flatMap((g) => g.items), [shown]);
  const current = flat[Math.min(active, flat.length - 1)];
  const optionId = (item: ComboboxItem) => `${id}-o-${item.id}`;

  const pick = (item: ComboboxItem) => {
    onSelect(item);
    setQuery("");
    setActive(0);
    if (multi) {
      inputRef.current?.focus();
    } else {
      setOpen(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => Math.max(0, Math.min(flat.length - 1, a + step)));
    } else if (e.key === "Enter") {
      if (open && current) {
        e.preventDefault();
        pick(current);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    }
  };

  const typed = query.trim();
  const none = open && typed && flat.length === 0 && noResults;

  return (
    <div className={styles.root}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.control}>
        <Search size={16} aria-hidden className={styles.icon} />
        <input
          ref={inputRef}
          id={id}
          className={styles.input}
          role="combobox"
          aria-expanded={open && flat.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            open && current ? optionId(current) : undefined
          }
          aria-describedby={help ? `${id}-help` : undefined}
          autoComplete="off"
          placeholder={placeholder}
          disabled={disabled}
          value={query}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {help && (
        <p id={`${id}-help`} className={styles.help}>
          {help}
        </p>
      )}

      {open && (flat.length > 0 || none) && (
        // The pointer must not take the focus away from the field.
        <div className={styles.pop} onMouseDown={(e) => e.preventDefault()}>
          {flat.length > 0 && (
            <div
              id={listId}
              role="listbox"
              aria-label={label}
              className={styles.list}
            >
              {shown.map((g, gi) => (
                <div
                  key={g.label}
                  role="group"
                  aria-labelledby={`${id}-g${gi}`}
                >
                  <div id={`${id}-g${gi}`} className={styles.group}>
                    {g.label}
                  </div>
                  {g.items.map((item) => {
                    const on = item === current;
                    return (
                      <div
                        key={item.id}
                        id={optionId(item)}
                        role="option"
                        aria-selected={on}
                        aria-label={rowName(item)}
                        className={styles.option}
                        data-active={on || undefined}
                        onMouseEnter={() => setActive(flat.indexOf(item))}
                        onClick={() => pick(item)}
                      >
                        <span className={styles.main}>
                          <span className={styles.name}>
                            {highlight(item.label, typed)}
                          </span>
                          {item.chip && (
                            <span className={styles.chip}>{item.chip}</span>
                          )}
                          {item.mono && (
                            <span className={styles.mono}>{item.mono}</span>
                          )}
                          {item.meta && (
                            <span className={styles.meta}>{item.meta}</span>
                          )}
                        </span>
                        {item.right && (
                          <span
                            className={styles.right}
                            data-tone={item.rightTone}
                          >
                            {item.right}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          {none && (
            <div className={styles.none}>
              <span>{noResults.text(typed)}</span>
              {noResults.action && (
                <button
                  type="button"
                  className={styles.noneAction}
                  onClick={() => noResults.action!.run(typed)}
                >
                  {noResults.action.label(typed)}
                </button>
              )}
            </div>
          )}
          <div className={styles.foot} aria-hidden>
            <span>↑ ↓ moverse · Intro {verb} · Esc cerrar</span>
            <span>
              {flat.length === 1 ? "1 resultado" : `${flat.length} resultados`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
