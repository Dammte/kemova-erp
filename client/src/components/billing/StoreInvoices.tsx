"use client";

import { useEffect, useState } from "react";
import { VAT_PCT } from "@/components/shipments/invoiceDraftModel";
import { API_URL, apiFetch } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { periodName } from "./billing";
import styles from "./StoreInvoices.module.css";

/** GET /api/stores/:id/invoices: what the store itself may read of an invoice. */
export interface StoreInvoice {
  id: string;
  period: string;
  odooRef: string | null;
  registeredAt: string | null;
  orders: number;
  total: string;
  lines: {
    orderCode: string;
    finishedAt: string;
    device: string | null;
    price: string;
    commissionAmount: string;
    pricingModel?: "commission" | "b2b";
    toKenova: string;
    adjustment: { description: string } | null;
  }[];
}

/** Base and VAT of a total with VAT included, in cents, rounded per line like Odoo. */
export function invoiceBreakdown(inv: Pick<StoreInvoice, "lines">) {
  let base = 0;
  let total = 0;
  for (const l of inv.lines) {
    const t = Math.round(Number(l.toKenova) * 100);
    base += Math.round((t * 100) / (100 + VAT_PCT));
    total += t;
  }
  return { base: base / 100, vat: (total - base) / 100, total: total / 100 };
}

const day = (iso: string) =>
  iso ? new Date(iso).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" }) : "";

/**
 * The invoices Kemova has issued to a partner store, with the orders each one
 * bills (Daniel, 2026-12-28). The store reads its own; the owner reads the same
 * list inside the store's settings.
 */
export function StoreInvoices({ storeId }: { storeId: string }) {
  const [invoices, setInvoices] = useState<StoreInvoice[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setInvoices(null);
    setFailed(false);
    apiFetch(`${API_URL}/stores/${storeId}/invoices`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const list = (await res.json()) as StoreInvoice[];
        if (live) setInvoices(list);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [storeId]);

  if (failed) {
    return (
      <p role="alert" className={styles.error}>
        No se han podido cargar las facturas.
      </p>
    );
  }
  if (invoices === null) return <p className={styles.muted}>Cargando facturas…</p>;
  if (invoices.length === 0) {
    return <p className={styles.muted}>Todavía no hay facturas emitidas a esta tienda.</p>;
  }

  return (
    <ul className={styles.list} aria-label="Facturas emitidas">
      {invoices.map((inv) => {
        const t = invoiceBreakdown(inv);
        return (
          <li key={inv.id} className={styles.card}>
            <div className={styles.head}>
              <h3 className={styles.title}>
                {inv.odooRef ?? "Factura"} · {periodName(inv.period)}
              </h3>
              <span className={styles.muted}>
                {inv.registeredAt ? `Emitida el ${day(inv.registeredAt)} · ` : ""}
                {inv.orders} {inv.orders === 1 ? "orden" : "órdenes"}
              </span>
            </div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Orden</th>
                    <th scope="col">Finalizada</th>
                    <th scope="col">Equipo</th>
                    <th scope="col" className={styles.right}>Precio al cliente</th>
                    <th scope="col" className={styles.right}>Comisión</th>
                    <th scope="col" className={styles.right}>Facturado</th>
                  </tr>
                </thead>
                <tbody>
                  {inv.lines.map((l) => (
                    <tr key={`${l.orderCode}-${l.finishedAt}-${l.toKenova}`}>
                      <td>{l.orderCode}</td>
                      <td>{day(l.finishedAt)}</td>
                      <td>{l.adjustment ? `Corrección: ${l.adjustment.description}` : (l.device ?? "—")}{l.pricingModel === "b2b" && !l.adjustment ? " · B2B" : ""}</td>
                      <td className={styles.right}>{l.adjustment ? "" : formatEur(l.price)}</td>
                      <td className={styles.right}>{l.adjustment ? "" : formatEur(l.commissionAmount)}</td>
                      <td className={styles.right}>{formatEur(l.toKenova)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={styles.foot}>
              <span>Base {formatEur(t.base)}</span>
              <span>IVA {VAT_PCT} % {formatEur(t.vat)}</span>
              <strong>Total {formatEur(t.total)}</strong>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
