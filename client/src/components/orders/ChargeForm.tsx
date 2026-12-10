"use client";

import Link from "next/link";
import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Banknote, CircleEllipsis, CreditCard, Landmark, Smartphone } from "lucide-react";
import { Button, MoneyInput, SelectTiles } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import styles from "./OrderPanel.module.css";

export const METHODS = [
  ["cash", "Efectivo"],
  ["card", "Tarjeta"],
  ["bizum", "Bizum"],
  ["transfer", "Transferencia"],
  ["other", "Otro"],
] as const;
export type Method = (typeof METHODS)[number][0];

const METHOD_ICON = { cash: Banknote, card: CreditCard, bizum: Smartphone, transfer: Landmark, other: CircleEllipsis };
/** Design R4: the methods as tiles with an icon. */
export const METHOD_TILES = METHODS.map(([value, label]) => {
  const Icon = METHOD_ICON[value];
  return { value, label, icon: <Icon size={20} aria-hidden /> };
});

/** What was charged, for the dialog's «done» view. */
export interface Charged {
  amount: number;
  method: Method;
}

/** Half the pending amount, rounded down to the cent. */
const half = (pending: number) => Math.floor(pending * 50) / 100;

/**
 * Design 2.1: records a charge on the order. Opens with the whole pending
 * amount written in; a charge can never leave the balance below zero. When
 * the customer pays more because the price went up, the way out is changing
 * the price first: with `onChangePrice` it opens the lines here, without it
 * it links to the order's page with them open.
 */
export function ChargeForm({
  orderId,
  pending,
  onDone,
  onCancel,
  onChangePrice,
}: {
  orderId: string;
  pending: number;
  onDone: (charged: Charged) => void;
  onCancel: () => void;
  /** null: the price cannot be changed here (a closed order), so nothing is offered. */
  onChangePrice?: (() => void) | null;
}) {
  // One id per charge: retrying after a lost connection records the same
  // payment again instead of a second one.
  const [paymentId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState<number | null>(pending);
  const [method, setMethod] = useState<Method | null>(null);
  const [given, setGiven] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Refused here, not in the field, so the form can offer to change the price.
  const over = amount !== null && Math.round(amount * 100) > Math.round(pending * 100);
  const missing =
    amount === null || amount <= 0
      ? "Escribe un importe mayor que 0."
      : over
        ? `No puede pasar de lo pendiente, ${formatEur(pending)}.`
        : method === null
        ? "Elige la forma de pago."
        : undefined;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (missing || saving) return;
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${orderId}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: paymentId, kind: "charge", amount, method, note: note.trim() || null }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha registrado el cobro."));
        return;
      }
      onDone({ amount: amount!, method: method! });
    } catch {
      setProblem(
        "No se ha registrado el cobro: se ha perdido la conexión. No cobres otra vez en el datáfono; reintenta y se apuntará el mismo cobro.",
      );
    } finally {
      setSaving(false);
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void submit();
    } else if (e.key === "Escape") {
      // Esc closes the form, not the whole panel.
      e.stopPropagation();
      onCancel();
    }
  };

  const change = amount !== null && given !== null ? given - amount : null;

  return (
    <form className={`${styles.finish} ${styles.charge}`} onSubmit={submit} onKeyDown={onKey} aria-label="Registrar cobro">
      <MoneyInput
        label="Importe"
        value={amount}
        onChange={setAmount}
        error={over ? `No puede pasar de lo pendiente, ${formatEur(pending)}.` : undefined}
        autoFocus
        onFocus={(e) => e.target.select()}
      />
      {over && (
        <p className={styles.muted}>
          ¿Ha cambiado el precio de la reparación? Cámbialo primero y luego cobra.{" "}
          {onChangePrice === null ? null : onChangePrice ? (
            <Button type="button" size="sm" variant="secondary" onClick={onChangePrice}>
              Cambiar el precio
            </Button>
          ) : (
            <Link href={`/ordenes/${orderId}?editar=servicios`}>Cambiar el precio</Link>
          )}
        </p>
      )}
      <div className={styles.chips}>
        <button type="button" className={styles.chip} onClick={() => setAmount(pending)}>
          Todo el pendiente · {formatEur(pending)}
        </button>
        {pending >= 0.02 && (
          <button type="button" className={styles.chip} onClick={() => setAmount(half(pending))}>
            50 % · {formatEur(half(pending))}
          </button>
        )}
      </div>

      <SelectTiles
        label="Forma de pago"
        name="method"
        className={styles.methodTiles}
        options={METHOD_TILES}
        value={method}
        onChange={setMethod}
      />

      {method === "cash" && (
        <>
          <MoneyInput label="Entrega el cliente · opcional" value={given} onChange={setGiven} />
          {change !== null && (
            <p className={change < 0 ? styles.error : styles.strong} aria-live="polite">
              {change < 0 ? `Faltan ${formatEur(-change)}` : `Cambio: ${formatEur(change)}`}
            </p>
          )}
        </>
      )}

      <label className={styles.label} htmlFor={`charge-note-${orderId}`}>
        Nota <span className={styles.muted}>· opcional</span>
      </label>
      <input
        id={`charge-note-${orderId}`}
        className={styles.input}
        value={note}
        maxLength={300}
        onChange={(e) => setNote(e.target.value)}
      />

      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}
      <p className={styles.actions}>
        {/* Design R4: the button says the amount, or what is missing. */}
        <Button type="submit" variant="primary" loading={saving} loadingText="Registrando…" disabledReason={missing}>
          {amount ? `Cobrar ${formatEur(amount)}` : "Escribe un importe"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </p>
    </form>
  );
}
