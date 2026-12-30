"use client";

import { useState } from "react";
import { Button, MoneyInput } from "@/components/ui";
import { useAuth } from "@/components/auth/AuthProvider";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { VAT_PCT } from "@/components/shipments/invoiceDraftModel";
import type { OrderDetail } from "./orderDetail";
import styles from "./OrderPanel.module.css";

type Line = OrderDetail["lines"][number];

const cents = (v: string | number | null | undefined) => Math.round(Number(v ?? 0) * 100);
const gross = (net: string) => Math.round(cents(net) * (1 + VAT_PCT / 100));

/**
 * What Kemova invoices (VAT included) from the B2B prices of the lines, and
 * whether every line has one. Once finished the order carries the frozen
 * amount, which is the one that counts.
 */
export function b2bSummary(order: Pick<OrderDetail, "lines" | "kemovaAmount" | "totalPrice">) {
  const lines = order.lines.filter((l) => l.kind === "service");
  const priced = lines.filter((l) => l.b2bUnitPrice != null);
  const sum = priced.reduce((n, l) => n + gross(l.b2bUnitPrice!) * l.quantity, 0);
  const frozen = order.kemovaAmount != null;
  const kemova = frozen ? cents(order.kemovaAmount) : sum;
  return {
    frozen,
    kemova,
    complete: lines.length > 0 && priced.length === lines.length,
    anyPriced: priced.length > 0,
    margin: cents(order.totalPrice) - kemova,
  };
}

/** One line of a B2B order: its B2B price, which the owner may set. */
function LineRow({ order, line, owner, onChanged }: { order: OrderDetail; line: Line; owner: boolean; onChanged?: () => void }) {
  const [value, setValue] = useState<number | null>(line.b2bUnitPrice == null ? null : Number(line.b2bUnitPrice));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const changed = (line.b2bUnitPrice == null ? null : Number(line.b2bUnitPrice)) !== value;

  const save = async (next: number | null) => {
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${order.id}/lines/${line.id}/b2b`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ b2bUnitPrice: next }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido guardar el precio B2B."));
        return;
      }
      onChanged?.();
    } catch {
      setProblem("No se ha podido guardar el precio B2B. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };

  const text = line.b2bUnitPrice == null ? "sin precio B2B (comisión de respaldo)" : `${formatEur(Number(line.b2bUnitPrice))} sin IVA`;
  return (
    <li>
      <span>
        {line.description}
        {line.quantity > 1 && ` × ${line.quantity}`} · {formatEur(Number(line.unitPrice))}
      </span>
      {owner ? (
        <span>
          <MoneyInput label={`Precio B2B de ${line.description} (sin IVA)`} value={value} onChange={setValue} />
          <Button size="sm" variant="ghost" loading={saving} disabledReason={changed ? undefined : "Sin cambios"} onClick={() => void save(value)}>
            Guardar
          </Button>
          {line.b2bUnitPrice != null && (
            <Button size="sm" variant="ghost" loading={saving} onClick={() => void save(null)}>
              Quitar
            </Button>
          )}
        </span>
      ) : (
        <span className={styles.muted}>{text}</span>
      )}
      {problem && (
        <span role="alert" className={styles.error}>
          {problem}
        </span>
      )}
    </li>
  );
}

/**
 * The B2B price of an order of a store on that model (Daniel, 2026-12-29): the
 * store sees what Kemova invoices and what it keeps; the owner can also give
 * each line its B2B price, which is how a line written by hand gets one.
 */
export function B2bBlock({ order, onChanged }: { order: OrderDetail; onChanged?: () => void }) {
  const { user } = useAuth();
  const owner = user?.role === "SUPER_ADMIN";
  if (order.pricingModel !== "b2b") return null;
  const lines = order.lines.filter((l) => l.kind === "service");
  const s = b2bSummary(order);
  return (
    <section className={styles.commission} aria-label="Precio B2B">
      <div className={styles.blockHead}>
        <h3 className={styles.commissionTitle}>Precio B2B</h3>
      </div>
      <ul>
        {lines.map((l) => (
          <LineRow key={`${l.id}-${l.b2bUnitPrice ?? ""}`} order={order} line={l} owner={owner} onChanged={onChanged} />
        ))}
      </ul>
      {(s.anyPriced || s.frozen) && (
        <p className={styles.muted}>
          {s.frozen ? "Kemova factura" : s.complete ? "Kemova facturaría" : "Kemova facturaría al menos"} {formatEur(s.kemova / 100)} (IVA incluido).
          {s.frozen || s.complete ? ` ${owner ? "La tienda se queda" : "Tu margen"}: ${formatEur(s.margin / 100)}.` : ""}
        </p>
      )}
      {!s.complete && (
        <p className={styles.muted}>
          Las líneas sin precio B2B se facturan restando la comisión de respaldo de la tienda.
        </p>
      )}
    </section>
  );
}
