"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Printer } from "lucide-react";
import { Button, MoneyInput } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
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
 * Daniel, 2026-12-15: the order's total can be changed right here, from the
 * list, without opening the lines. The server keeps the difference as an
 * «Ajuste» line that is not announced: only the final price shows.
 */
function TotalEditor({ order, onSaved }: { order: OrderDetail; onSaved: () => void }) {
  const total = Number(order.totalPrice ?? 0);
  const paid = Number(order.amountPaid ?? 0);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<number | null>(total);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (order.status === "entregado" || order.status === "cancelado") return null;
  if (!editing) {
    return (
      <p className={styles.pendingContext}>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
          Cambiar el total · {formatEur(total)}
        </Button>
      </p>
    );
  }
  const low = value !== null && value < paid;
  const save = async () => {
    if (value === null || low) return;
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ totalPrice: value, expectedUpdatedAt: order.updatedAt }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha guardado el total."));
        setSaving(false);
        return;
      }
      setEditing(false);
      setSaving(false);
      onSaved();
    } catch {
      setProblem("No se ha guardado el total. Comprueba la conexión.");
      setSaving(false);
    }
  };
  return (
    <form
      aria-label="Cambiar el total"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <MoneyInput
        label="Total de la orden"
        value={value}
        onChange={setValue}
        error={low ? `Ya se han cobrado ${formatEur(paid)}; el total no puede ser menor.` : undefined}
        autoFocus
      />
      {problem && (
        <p className={styles.dialogError} role="alert">
          {problem}
        </p>
      )}
      <p className={styles.chargedActions}>
        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
          Cancelar
        </Button>
        <Button
          type="submit"
          variant="primary"
          loading={saving}
          disabledReason={value === null ? "Escribe el nuevo total." : low ? "El total no puede ser menor que lo cobrado." : undefined}
        >
          Guardar total
        </Button>
      </p>
    </form>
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
          <TotalEditor
            key={`${data.order.updatedAt}`}
            order={data.order}
            onSaved={() => {
              retry();
              onChanged();
            }}
          />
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
