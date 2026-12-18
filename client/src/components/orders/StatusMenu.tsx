"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check } from "lucide-react";
import { STATUS_ICON, STATUS_LABEL, StatusChip, type OrderStatus } from "@/components/ui";
import styles from "./StatusMenu.module.css";

/**
 * Statuses the list changes on the spot. Finishing asks for the work done
 * (its own dialog); cancelling and delivering ask for more (reason, payment),
 * so they open the order's panel.
 */
export const QUICK_STATUSES: OrderStatus[] = [
  "pendiente_cliente",
  "en_progreso",
  "pendiente_piezas",
];

/**
 * What a partner store sets on the spot (Daniel, 2026-12-10): back to work.
 * It also cancels, and delivers once the workshop has finished the order;
 * the other statuses are the workshop's.
 */
export const STORE_QUICK_STATUSES: OrderStatus[] = ["en_progreso"];

/** Why a partner store cannot deliver an order yet. */
export const NOT_FINISHED_YET = "Se entrega cuando el taller la ha finalizado";

interface Props {
  code: string;
  status: OrderStatus;
  onChange: (status: OrderStatus) => void;
  /** Opens the «Finalizar» dialog over the list. */
  onFinish: () => void;
  /** Why this user cannot finish the order (its device is away), if so. */
  finishBlocked?: string | null;
  /** Opens the order's panel, where cancelling and delivering happen. */
  onOpen: () => void;
  /** Opens the order's panel at the delivery (Daniel, 2026-12-06). */
  onDeliver?: () => void;
  /** Why it cannot be delivered yet (its device is away), if so. */
  deliverBlocked?: string | null;
  /** A partner store: only «En progreso», cancelling and delivering a finished order. */
  storeOnly?: boolean;
}

/** Design 1.4: the status chip of a row is a menu to move the order on. */
export function StatusMenu({
  code,
  status,
  onChange,
  onFinish,
  onOpen,
  finishBlocked,
  onDeliver,
  deliverBlocked,
  storeOnly = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrap = useRef<HTMLDivElement>(null);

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

  // Delivered and cancelled orders are closed: they change from their panel.
  const finished = status === "finalizado";
  if (!finished && !QUICK_STATUSES.includes(status)) return <StatusChip status={status} />;

  const pick = (next: OrderStatus) => {
    setOpen(false);
    if (next !== status) onChange(next);
  };
  const then = (go: () => void) => () => {
    setOpen(false);
    go();
  };
  // A finished order can only go back to work or be delivered.
  const quick: OrderStatus[] = finished || storeOnly ? STORE_QUICK_STATUSES : QUICK_STATUSES;
  const notDeliverable = deliverBlocked ?? (storeOnly && !finished ? NOT_FINISHED_YET : null);

  return (
    // Clicks here must not open the row.
    <div className={styles.wrap} ref={wrap} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={styles.trigger}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`${STATUS_LABEL[status]}: cambiar estado de ${code}`}
        onClick={() => setOpen((o) => !o)}
      >
        <StatusChip status={status} editable />
      </button>

      {open && (
        <div id={menuId} className={styles.menu}>
          <p className={styles.head}>Cambiar estado de {code}</p>
          {finished && (
            <p className={`${styles.item} ${styles.static}`} aria-current="true">
              <Label status="finalizado" />
              <Check size={16} aria-hidden className={styles.check} />
            </p>
          )}
          {quick.map((s) => (
            <button
              key={s}
              type="button"
              className={styles.item}
              aria-current={s === status ? "true" : undefined}
              onClick={() => pick(s)}
            >
              <Label status={s} />
              {s === status && <Check size={16} aria-hidden className={styles.check} />}
            </button>
          ))}
          {/* Daniel, 2026-12-06: «Entregado» beside the other statuses, also before finishing. */}
          {onDeliver &&
            (notDeliverable ? (
              <p className={`${styles.item} ${styles.static}`}>
                <Label status="entregado" />
                <span className={styles.hint}>{notDeliverable}</span>
              </p>
            ) : (
              <button type="button" className={styles.item} aria-label="Entregado…" onClick={then(onDeliver)}>
                <Label status="entregado" />…
              </button>
            ))}
          {finished ? (
            !onDeliver && (
              <button type="button" className={styles.item} onClick={then(onOpen)}>
                Entregar…
              </button>
            )
          ) : (
            <>
              {storeOnly ? null : finishBlocked ? (
                <p className={`${styles.item} ${styles.static}`}>
                  Finalizar…<span className={styles.hint}>{finishBlocked}</span>
                </p>
              ) : (
                <button type="button" className={styles.item} onClick={then(onFinish)}>
                  Finalizar…
                </button>
              )}
              <button type="button" className={styles.item} onClick={then(onOpen)}>
                Cancelar…
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** A status in the menu: its icon in the status colour, so it reads at a glance, and its name. */
function Label({ status }: { status: OrderStatus }) {
  const Icon = STATUS_ICON[status];
  return (
    <span className={styles.label}>
      <Icon size={16} aria-hidden className={`${styles.icon} ${styles[`s_${status}`]}`} />
      {STATUS_LABEL[status]}
    </span>
  );
}
