"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import styles from "./Page.module.css";

/**
 * «full» for work tables (Órdenes, Inventario…): all the space there is.
 * «read» for forms and reading (Plantillas, Copia de seguridad): at most
 * 1.200 px, left aligned. «narrow» is the single centred column of
 * Localizar reparación (640 px).
 */
export type PageWidth = "full" | "read" | "narrow";

/**
 * Design R5 A·01 «Plantilla de página»: the same padding, width and gap
 * between the header and what comes under it, on every section.
 */
export function Page({
  width = "full",
  label,
  className,
  children,
}: {
  width?: PageWidth;
  /** Names the region when the page has no other landmark. */
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={className ? `${styles.page} ${className}` : styles.page}
      data-width={width}
      aria-label={label}
    >
      {children}
    </section>
  );
}

/** A secondary action: a button inline on a computer, a «⋯» item on a phone. */
export interface PageAction {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
}

/**
 * The header of every page, in this order: the title (with a subtitle or
 * counter under it), the period or store selectors at its right, the
 * secondary actions and, last, the only primary one. On a phone the
 * secondary actions fold into «⋯» and the primary stays at the top right.
 */
export function PageHeader({
  title,
  meta,
  controls,
  actions = [],
  primary,
}: {
  title: ReactNode;
  meta?: ReactNode;
  /** Period, month or store pickers. */
  controls?: ReactNode;
  actions?: readonly PageAction[];
  primary?: ReactNode;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.heading}>
        <h1 className={styles.title}>{title}</h1>
        {meta && <p className={styles.meta}>{meta}</p>}
      </div>
      {controls && <div className={styles.controls}>{controls}</div>}
      {(actions.length > 0 || primary) && (
        <div className={styles.actions}>
          {actions.length > 0 && (
            <>
              <div className={styles.inline}>
                {actions.map((a) => (
                  <ActionButton key={a.label} action={a} />
                ))}
              </div>
              <MoreMenu actions={actions} />
            </>
          )}
          {primary}
        </div>
      )}
    </header>
  );
}

function ActionButton({ action }: { action: PageAction }) {
  if (action.href && !action.disabled) {
    return (
      <Link href={action.href} className={styles.action}>
        {action.icon}
        {action.label}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={styles.action}
      onClick={action.onClick}
      disabled={action.disabled}
    >
      {action.icon}
      {action.label}
    </button>
  );
}

const ENABLED_ITEM = '[role="menuitem"]:not([aria-disabled="true"])';

function MoreMenu({ actions }: { actions: readonly PageAction[] }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const items = () =>
    Array.from(list.current?.querySelectorAll<HTMLElement>(ENABLED_ITEM) ?? []);

  // Clicking anywhere else closes it.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  // Opening puts the focus on the first item, as a menu does.
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(ENABLED_ITEM)?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      e.preventDefault();
      all[(i + all.length) % all.length]?.focus();
    };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(all.length - 1);
    else if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") setOpen(false);
  };

  return (
    <div className={styles.more} ref={root}>
      <button
        ref={button}
        type="button"
        className={styles.moreButton}
        aria-label="Más acciones"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <MoreHorizontal size={20} aria-hidden />
      </button>
      {open && (
        <div
          ref={list}
          id={id}
          role="menu"
          aria-label="Más acciones"
          className={styles.menu}
          onKeyDown={onKey}
        >
          {actions.map((a) =>
            a.href && !a.disabled ? (
              <Link
                key={a.label}
                href={a.href}
                role="menuitem"
                tabIndex={-1}
                className={styles.item}
                onClick={() => setOpen(false)}
              >
                {a.icon}
                {a.label}
              </Link>
            ) : (
              <button
                key={a.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={styles.item}
                aria-disabled={a.disabled || undefined}
                onClick={() => {
                  if (a.disabled) return;
                  close();
                  a.onClick?.();
                }}
              >
                {a.icon}
                {a.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
