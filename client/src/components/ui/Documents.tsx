"use client";

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import styles from "./Documents.module.css";

/**
 * Design R5 C «Chips de documento»: the state of a document (a return, an
 * invoice report, an expense), square-cornered so it never reads as an
 * order's status pill.
 * - draft: still being written (Borrador, En revisión);
 * - pending: out, waiting for the other side (Enviada, Listo para Odoo);
 * - done: closed and squared (Abonada, Registrado, Pagado);
 * - late: waiting too long (Sin abono +30 días);
 * - void: no longer counts (Anulada, Quitada).
 */
export type DocTone = "draft" | "pending" | "done" | "late" | "void";

export function DocChip({
  tone,
  children,
}: {
  tone: DocTone;
  children: ReactNode;
}) {
  return (
    <span className={styles.chip} data-tone={tone}>
      {children}
    </span>
  );
}

export interface Balance {
  id: string;
  name: string;
  /** Already formatted («120,50 €»). */
  amount: string;
  /** «pendiente de abonar · 2 devoluciones». */
  sub: string;
  /** Something to look at («1 sin abono hace más de 30 días»). */
  warn?: string;
}

/**
 * Design R5 C «Lista de saldos»: what each supplier or store owes, one row
 * each, the amount at the right. Tapping a row filters the list beside it;
 * tapping it again shows them all. Shared by Devoluciones, Comisiones and
 * Facturación.
 */
export function BalanceList({
  title,
  meta,
  items,
  selected,
  onPick,
}: {
  title: string;
  meta?: string;
  items: readonly Balance[];
  selected?: string | null;
  onPick?: (id: string | null) => void;
}) {
  const headId = `balances-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section className={styles.balances} aria-labelledby={headId}>
      <div className={styles.head}>
        <h2 id={headId} className={styles.title}>
          {title}
        </h2>
        {meta && <span className={styles.meta}>{meta}</span>}
      </div>
      <ul className={styles.rows}>
        {items.map((b) => {
          const body = (
            <>
              <span className={styles.line}>
                <strong className={styles.name}>{b.name}</strong>
                <strong className={styles.amount}>{b.amount}</strong>
              </span>
              <span className={styles.sub}>{b.sub}</span>
              {b.warn && (
                <span className={styles.warn}>
                  <AlertTriangle size={13} aria-hidden />
                  {b.warn}
                </span>
              )}
            </>
          );
          return (
            <li key={b.id}>
              {onPick ? (
                <button
                  type="button"
                  className={styles.row}
                  aria-pressed={selected === b.id}
                  onClick={() => onPick(selected === b.id ? null : b.id)}
                >
                  {body}
                </button>
              ) : (
                <div className={styles.row}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
