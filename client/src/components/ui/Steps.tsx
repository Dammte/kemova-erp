"use client";

import styles from "./Steps.module.css";

export interface Step {
  label: string;
  /** When it was reached, already written («05/12/2026»). */
  when?: string | null;
}

/**
 * Design R5 C·D: the stages of a document in one line (Borrador → Enviada →
 * Abonada; En revisión → Listo para Odoo → Registrado). The ones behind are
 * ticked, the current one is bold and the last one is ticked once reached.
 */
export function Steps({
  label,
  steps,
  current,
}: {
  label: string;
  steps: readonly Step[];
  /** Index of the stage the document is in. */
  current: number;
}) {
  const last = steps.length - 1;
  return (
    <ol className={styles.steps} aria-label={label}>
      {steps.map((s, i) => {
        const done = i < current || (i === current && i === last);
        return (
          <li
            key={s.label}
            className={styles.step}
            data-state={done ? "done" : i === current ? "current" : "todo"}
            aria-current={i === current ? "step" : undefined}
          >
            <span className={styles.mark} aria-hidden>
              {done ? "✓" : i + 1}
            </span>
            <span>
              {s.label}
              {s.when && <span className={styles.when}>{s.when}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
