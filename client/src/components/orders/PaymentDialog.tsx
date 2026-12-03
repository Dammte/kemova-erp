"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Printer } from "lucide-react";
import { Button } from "@/components/ui";
import { formatEur } from "@/lib/format";
import { PaymentsBlock, useOrder, type MoneyStep } from "./OrderBlocks";
import { METHODS, type Charged } from "./ChargeForm";
import { ListDialog } from "./ListDialog";
import type { OrderDetail } from "./orderDetail";
import type { OrderRow } from "./orderListModel";
import styles from "./OrderList.module.css";

const METHOD_NAME = Object.fromEntries(METHODS) as Record<Charged["method"], string>;

/**
 * Design R4: what is pending leads, large, with a bar of what is already
 * charged; the total and the charged amount are its context.
 */
function Pending({ order }: { order: OrderDetail }) {
  const total = Number(order.totalPrice ?? 0);
  const paid = Number(order.amountPaid ?? 0);
  const share = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  return (
    <div className={styles.pending}>
      <span className={styles.pendingLabel}>Pendiente</span>
      <strong className={styles.pendingAmount}>{formatEur(order.balance)}</strong>
      <div
        className={styles.paidBar}
        role="progressbar"
        aria-label="Cobrado"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share}
      >
        <span style={{ width: `${share}%` }} />
      </div>
      <span className={styles.pendingContext}>
        Cobrado {formatEur(paid)} · {share} % · Total {formatEur(total)}
      </span>
    </div>
  );
}

/**
 * Daniel, 2026-12-01: the money of one order straight from the list, like
 * «Finalizar»: what is owed, the charges and refunds so far, and the form to
 * charge (method, amount) without opening the order.
 */
export function PaymentDialog({
  row,
  onClose,
  onChanged,
}: {
  row: Pick<OrderRow, "id" | "code" | "clientName" | "device" | "balance">;
  onClose: () => void;
  /** A charge or refund was saved: the list reloads. */
  onChanged: () => void;
}) {
  const { data, error, retry } = useOrder(row.id);
  // Something owed: the charge form is what the click was for.
  const [money, setMoney] = useState<MoneyStep>(row.balance > 0 ? "charge" : "idle");
  // Design R4: after a charge the same window says what was charged.
  const [charged, setCharged] = useState<Charged | null>(null);

  return (
    <ListDialog
      title={`Cobro de ${row.code}`}
      sub={`${row.clientName}${row.device ? ` · ${row.device}` : ""}`}
      onClose={onClose}
    >
      {error ? (
        <p className={styles.dialogError} role="alert">
          No se ha podido abrir la orden.{" "}
          <Button variant="ghost" size="sm" onClick={retry}>
            Reintentar
          </Button>
        </p>
      ) : !data ? (
        <p className={styles.dialogSub}>Cargando la orden…</p>
      ) : charged ? (
        <div className={styles.charged} role="status">
          <CheckCircle2 size={32} aria-hidden className={styles.chargedIcon} />
          <p className={styles.chargedTitle}>
            Cobrados {formatEur(charged.amount)} · {METHOD_NAME[charged.method]}
          </p>
          <p className={styles.pendingContext}>
            Total {formatEur(data.order.totalPrice)} · cobrado {formatEur(data.order.amountPaid)} · pendiente{" "}
            {formatEur(data.order.balance)}
          </p>
          <p className={styles.chargedActions}>
            <Link className={styles.textLink} href={`/ordenes/${row.id}/resguardo`} target="_blank">
              <Printer size={16} aria-hidden /> Imprimir resguardo
            </Link>
            <Button variant="primary" onClick={onClose} autoFocus>
              Hecho
            </Button>
          </p>
        </div>
      ) : (
        <>
          <Pending order={data.order} />
          <PaymentsBlock
            order={data.order}
            payments={data.payments}
            money={data.order.status === "cancelado" && money === "charge" ? "idle" : money}
            onMoney={setMoney}
            onChanged={() => {
              retry();
              onChanged();
            }}
            onCharged={setCharged}
          />
        </>
      )}
    </ListDialog>
  );
}
