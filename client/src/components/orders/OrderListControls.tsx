"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Filter } from "lucide-react";
import { STATUS_LABEL, type OrderStatus } from "@/components/ui";
import { COLUMN_SORTS, nextSort, sortColumn, type OrderSort, type SortColumn } from "./orderListModel";
import styles from "./OrderListControls.module.css";

/**
 * Daniel, 2026-12-18: a column header that sorts. One click sorts one way, a
 * second click the other; the arrow says which one is active.
 */
export function SortHeader({
  column,
  sort,
  onSort,
  label,
  className,
}: {
  column: SortColumn;
  sort: OrderSort;
  onSort: (next: OrderSort) => void;
  label: string;
  className?: string;
}) {
  const active = sortColumn(sort);
  const on = active?.column === column;
  const Icon = !on ? ArrowUpDown : active.desc ? ArrowDown : ArrowUp;
  return (
    <th
      scope="col"
      className={className}
      aria-sort={on ? (active.desc ? "descending" : "ascending") : "none"}
    >
      <button
        type="button"
        className={`${styles.sortButton} ${on ? styles.sortOn : ""}`}
        title={`Ordenar por ${COLUMN_SORTS[column].label.toLowerCase()}`}
        onClick={() => onSort(nextSort(sort, column))}
      >
        {label}
        <Icon size={13} aria-hidden />
      </button>
    </th>
  );
}

const STATUSES: OrderStatus[] = [
  "en_progreso",
  "pendiente_cliente",
  "pendiente_piezas",
  "finalizado",
  "entregado",
  "cancelado",
];

/**
 * «Ocultar estados»: leaves out the orders in the statuses ticked, over the
 * tab chosen. Nothing is hidden until someone asks.
 */
export function HideStatuses({ hidden, onChange }: { hidden: OrderStatus[]; onChange: (next: OrderStatus[]) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  const toggle = (s: OrderStatus) => onChange(hidden.includes(s) ? hidden.filter((x) => x !== s) : [...hidden, s]);

  return (
    <div className={styles.wrap} ref={wrap}>
      <button
        type="button"
        className={`${styles.trigger} ${hidden.length ? styles.triggerOn : ""}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        <Filter size={14} aria-hidden />
        {hidden.length ? `Ocultando ${hidden.length}` : "Ocultar estados"}
      </button>
      {open && (
        <div id={id} role="group" aria-label="Estados que se ocultan" className={styles.menu}>
          {STATUSES.map((s) => (
            <label key={s} className={styles.option}>
              <input type="checkbox" checked={hidden.includes(s)} onChange={() => toggle(s)} />
              {STATUS_LABEL[s]}
            </label>
          ))}
          {hidden.length > 0 && (
            <button type="button" className={styles.clear} onClick={() => onChange([])}>
              Mostrar todos
            </button>
          )}
        </div>
      )}
    </div>
  );
}
