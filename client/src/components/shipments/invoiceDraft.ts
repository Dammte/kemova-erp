import type { BillingPeriod } from "@/components/stores/stores";
import type { CommissionMonth } from "./Commissions";

/** VAT Kemova charges the partner store (Daniel, 2026-12-03; to confirm with the gestoría). */
export const VAT_PCT = 21;

export interface DraftLine {
  orderId: string;
  orderCode: string;
  deliveredAt: string;
  concept: string;
  /** Cents, VAT included: what the customer paid minus the store's commission. */
  total: number;
  base: number;
  vat: number;
}

export interface InvoiceDraft {
  /** The orders it covers: all the month's, or one when invoiced per order. */
  lines: DraftLine[];
  base: number;
  vat: number;
  total: number;
}

const cents = (v: string) => Math.round(Number(v) * 100);

/**
 * «Precio menos comisión»: each delivered order is invoiced to the store at
 * what the customer paid minus the store's commission. That amount already
 * includes VAT, as the customer's price did, so the base is taken out of it.
 * VAT is rounded per line, as Odoo does by default. Orders that leave
 * nothing (a warranty claim paid at 0) are left out.
 */
export function draftLines(data: CommissionMonth): DraftLine[] {
  return data.lines
    .map((l) => {
      const total = cents(l.amountPaid) - cents(l.commissionAmount);
      const base = Math.round((total * 100) / (100 + VAT_PCT));
      return {
        orderId: l.orderId,
        orderCode: l.orderCode,
        deliveredAt: l.deliveredAt,
        concept: `Reparación ${l.device ?? "de equipo"} · orden ${l.orderCode}`,
        total,
        base,
        vat: total - base,
      };
    })
    .filter((l) => l.total !== 0);
}

function sum(lines: DraftLine[]): InvoiceDraft {
  return {
    lines,
    base: lines.reduce((n, l) => n + l.base, 0),
    vat: lines.reduce((n, l) => n + l.vat, 0),
    total: lines.reduce((n, l) => n + l.total, 0),
  };
}

/** One draft for the month, or one per order, as the store is set up. */
export function invoiceDrafts(
  data: CommissionMonth,
  period: BillingPeriod,
): InvoiceDraft[] {
  const lines = draftLines(data);
  if (lines.length === 0) return [];
  return period === "per_order" ? lines.map((l) => sum([l])) : [sum(lines)];
}

export const euros = (c: number) => (c / 100).toFixed(2);
