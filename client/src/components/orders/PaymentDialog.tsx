"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { MoneyTotals, PaymentsBlock, useOrder, type MoneyStep } from "./OrderBlocks";
import { ListDialog } from "./ListDialog";
import type { OrderRow } from "./orderList";
import styles from "./OrderList.module.css";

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
      ) : (
        <>
          <MoneyTotals order={data.order} />
          <PaymentsBlock
            order={data.order}
            payments={data.payments}
            money={data.order.status === "cancelado" && money === "charge" ? "idle" : money}
            onMoney={setMoney}
            onChanged={() => {
              retry();
              onChanged();
            }}
          />
        </>
      )}
    </ListDialog>
  );
}
