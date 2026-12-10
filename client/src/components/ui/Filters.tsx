"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import styles from "./Filters.module.css";

export interface ViewOption<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  /** A view that is a page of its own (Tarifas · Lista). */
  href?: string;
}

/**
 * Design R5 A·04 «Cambio de vista»: the same data, another way to see it
 * (Matriz/Lista, Día/Semana). At most three options with an icon, a small
 * 36 px segmented control at the right of the tabs or the search.
 */
export function ViewSwitch<T extends string>({
  label,
  options,
  current,
  onChange,
}: {
  label: string;
  options: readonly ViewOption<T>[];
  current: T;
  onChange?: (id: T) => void;
}) {
  return (
    <div className={styles.views} role="group" aria-label={label}>
      {options.map((o) =>
        o.href ? (
          <Link
            key={o.id}
            href={o.href}
            className={styles.view}
            aria-current={o.id === current ? "page" : undefined}
          >
            {o.icon}
            {o.label}
          </Link>
        ) : (
          <button
            key={o.id}
            type="button"
            className={styles.view}
            aria-pressed={o.id === current}
            onClick={() => onChange?.(o.id)}
          >
            {o.icon}
            {o.label}
          </button>
        ),
      )}
    </div>
  );
}

export interface QuickFilter<T extends string> {
  id: T;
  label: string;
  /** How many rows it leaves; with 0 the chip dims but can still be pressed. */
  count?: number;
}

/**
 * Design R5 A·04 «Filtro rápido»: chips that cut the current list. They
 * combine, carry a count, and «Limpiar» turns them all off. The page keeps
 * the active ones in the address.
 */
export function QuickFilters<T extends string>({
  label,
  filters,
  active,
  onToggle,
  onClear,
}: {
  label: string;
  filters: readonly QuickFilter<T>[];
  active: readonly T[];
  onToggle: (id: T) => void;
  onClear: () => void;
}) {
  return (
    <div className={styles.quick} role="group" aria-label={label}>
      <div className={styles.chips}>
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            className={styles.chip}
            aria-pressed={active.includes(f.id)}
            data-empty={f.count === 0 || undefined}
            onClick={() => onToggle(f.id)}
          >
            {f.label}
            {f.count !== undefined && (
              <span className={styles.count}>{f.count}</span>
            )}
          </button>
        ))}
      </div>
      {active.length > 0 && (
        <button type="button" className={styles.clear} onClick={onClear}>
          Limpiar
        </button>
      )}
    </div>
  );
}
