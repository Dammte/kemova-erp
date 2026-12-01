"use client";

import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import styles from "./OrderList.module.css";

/**
 * The frame of a dialog over the order list (design R3 3.2): a title, the
 * client and device under it, a close button, Esc to close and Ctrl+Intro to
 * submit the form inside.
 */
export function ListDialog({
  title,
  sub,
  onClose,
  children,
}: {
  title: ReactNode;
  sub: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      dialogRef.current?.querySelector("form")?.requestSubmit();
    }
  };

  return createPortal(
    <>
      <div className={styles.backdrop} onClick={onClose} aria-hidden />
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKey}
      >
        <header className={styles.dialogHead}>
          <div>
            <h2 id={titleId} className={styles.dialogTitle}>
              {title}
            </h2>
            <p className={styles.dialogSub}>{sub}</p>
          </div>
          <button type="button" className={styles.dialogClose} aria-label="Cerrar" onClick={onClose}>
            <X size={18} aria-hidden />
          </button>
        </header>
        {children}
      </div>
    </>,
    document.body,
  );
}
