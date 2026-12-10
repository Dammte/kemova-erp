"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import styles from "./Kpi.module.css";

/**
 * Design R5 D «Tarjeta de cifra», four variants:
 * - neutral: most figures (Ingresos);
 * - strong: the one figure that sums the rest up (Beneficio, Total cobrado);
 * - reserve: money that is not yours to spend (IVA a apartar);
 * - loss: a real loss, the only red one.
 */
export type KpiTone = "neutral" | "strong" | "reserve" | "loss";

/** The row of figures: 6 across on a computer, 3 × 2 on a tablet, 2 on a phone. */
export function KpiGrid({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.grid} aria-label={label}>
      {children}
    </section>
  );
}

/**
 * One figure with its name and, always, a line saying what it is or why it
 * is zero: a bare «0,00 €» explains nothing.
 */
export function KpiTile({
  label,
  value,
  sub,
  tone = "neutral",
  alert = false,
  href,
}: {
  label: string;
  value: ReactNode;
  sub: ReactNode;
  tone?: KpiTone;
  /** The sub line is a warning (orders late). */
  alert?: boolean;
  /** The figure opens the list behind it. */
  href?: string;
}) {
  const body = (
    <>
      <span className={styles.label}>{label}</span>
      <span className={styles.value}>{value}</span>
      <span className={alert ? `${styles.sub} ${styles.alert}` : styles.sub}>
        {sub}
      </span>
    </>
  );
  return href ? (
    <Link href={href} className={styles.tile} data-tone={tone}>
      {body}
    </Link>
  ) : (
    <div className={styles.tile} data-tone={tone}>
      {body}
    </div>
  );
}
