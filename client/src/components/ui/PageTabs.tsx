"use client";

import { useRef, type KeyboardEvent } from "react";
import Link from "next/link";
import styles from "./PageTabs.module.css";

export interface PageTab<T extends string> {
  id: T;
  label: string;
  /** A count after the label; null shows «–» while it loads. */
  count?: number | null;
  /** A tab that is a page of its own: a link, marked as the current page. */
  href?: string;
}

/**
 * Design R5 A·04 «Pestañas de página»: they change the set of data or the
 * subsection, carry a count, sit in one underlined row and never wrap; on a
 * phone the row scrolls sideways with a fade at the edge.
 *
 * Tabs with `href` are links (Proveedores, Envíos); the others are a
 * tablist that answers ← → and Inicio/Fin.
 */
export function PageTabs<T extends string>({
  label,
  tabs,
  current,
  onSelect,
  showZero = false,
  idPrefix,
  panelId,
}: {
  label: string;
  tabs: readonly PageTab<T>[];
  current: T;
  onSelect?: (id: T) => void;
  /** Show «0» counts too (Órdenes by status). */
  showZero?: boolean;
  /** Ids of the tabs: `${idPrefix}-${id}`, for a panel labelled by its tab. */
  idPrefix?: string;
  /** The panel the tabs control. */
  panelId?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const badge = (count: number | null | undefined, on: boolean) =>
    count === undefined || (count === 0 && !showZero) ? null : (
      <span className={styles.count} data-on={on || undefined}>
        {count ?? "–"}
      </span>
    );

  if (tabs.every((t) => t.href)) {
    return (
      <nav className={styles.row} aria-label={label}>
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={t.href!}
            className={styles.tab}
            aria-current={t.id === current ? "page" : undefined}
          >
            {t.label}
            {badge(t.count, t.id === current)}
          </Link>
        ))}
      </nav>
    );
  }

  const move = (e: KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.id === current);
    const to =
      e.key === "ArrowRight"
        ? (at + 1) % tabs.length
        : e.key === "ArrowLeft"
          ? (at - 1 + tabs.length) % tabs.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? tabs.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    onSelect?.(tabs[to].id);
    row.current
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [to]?.focus();
  };

  return (
    <div
      ref={row}
      className={styles.row}
      role="tablist"
      aria-label={label}
      onKeyDown={move}
    >
      {tabs.map((t) => {
        const on = t.id === current;
        return (
          <button
            key={t.id}
            id={idPrefix ? `${idPrefix}-${t.id}` : undefined}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            className={styles.tab}
            onClick={() => onSelect?.(t.id)}
          >
            {t.label}
            {badge(t.count, on)}
          </button>
        );
      })}
    </div>
  );
}
