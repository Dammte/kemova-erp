"use client";

import {
  useId,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Button, type ButtonVariant } from "./Button";
import styles from "./ActionCard.module.css";

/**
 * Design R5 A·07: one template for Finalizar, Entregar, Pedir pieza, Cobrar,
 * Cancelar, Avisar, Devolver cobro and Eliminar.
 *
 * - Header: the verb and the code («Cancelar MP-0001») and a summary line;
 *   a second line when the action has an added effect.
 * - Body: sections with a title; a section that is missing something is
 *   marked on its own (red border, soft background).
 * - Fixed foot: «Volver» on the left and the action on the right. When
 *   something is missing the button says what («Escribe el motivo») instead
 *   of a small text under it.
 *
 * Ctrl+Intro confirms and Esc goes back.
 */
export function ActionCard({
  title,
  summary,
  effect,
  submitLabel,
  missing,
  variant = "primary",
  saving = false,
  problem,
  onSubmit,
  onBack,
  extraActions,
  bare = false,
  children,
}: {
  title: string;
  summary?: ReactNode;
  /** «También queda como finalizada». */
  effect?: ReactNode;
  submitLabel: string;
  /** What is missing, as an order («Escribe el motivo»): it replaces the label. */
  missing?: string | null;
  variant?: Extract<ButtonVariant, "primary" | "danger">;
  saving?: boolean;
  /** Why the server refused; shown above the foot. */
  problem?: string | null;
  onSubmit: () => void;
  onBack: () => void;
  /** Secondary actions, between «Volver» and the main one. */
  extraActions?: ReactNode;
  /** Inside a dialog that already shows the title: no header and no frame. */
  bare?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!missing && !saving) onSubmit();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      // The card answers it; a dialog around it must not submit again.
      e.preventDefault();
      e.stopPropagation();
      submit();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      onBack();
    }
  };
  return (
    <form
      className={bare ? styles.bare : styles.card}
      aria-labelledby={bare ? undefined : titleId}
      aria-label={bare ? title : undefined}
      onSubmit={submit}
      onKeyDown={onKey}
    >
      {!bare && (
        <header className={styles.head}>
          <h3 id={titleId} className={styles.title}>
            {title}
          </h3>
          {summary && <p className={styles.summary}>{summary}</p>}
          {effect && <p className={styles.effect}>{effect}</p>}
        </header>
      )}
      <div className={styles.body}>{children}</div>
      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <footer className={styles.foot}>
        <Button variant="ghost" onClick={onBack}>
          Volver
        </Button>
        <span className={styles.end}>
          {extraActions}
          <Button
            type="submit"
            variant={variant}
            loading={saving}
            aria-disabled={missing ? true : undefined}
            className={missing ? styles.wanting : undefined}
          >
            {missing || submitLabel}
          </Button>
        </span>
      </footer>
    </form>
  );
}

/** A titled block of the card; `invalid` marks what is still missing. */
export function ActionSection({
  title,
  note,
  invalid = false,
  children,
}: {
  title?: ReactNode;
  /** Grey text after the title. */
  note?: ReactNode;
  invalid?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={styles.section} data-invalid={invalid || undefined}>
      {title && (
        <h4 className={styles.sectionTitle}>
          {title}
          {note && <span className={styles.note}> · {note}</span>}
        </h4>
      )}
      {children}
    </section>
  );
}
