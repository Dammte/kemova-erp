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
  /** «Factura del mes», «Factura de la semana del 1 al 7 dic.», «Factura de VC-0012». */
  title: string;
  /** The orders it covers: the month's, the week's, or one when invoiced per order. */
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

function sum(title: string, lines: DraftLine[]): InvoiceDraft {
  return {
    title,
    lines,
    base: lines.reduce((n, l) => n + l.base, 0),
    vat: lines.reduce((n, l) => n + l.vat, 0),
    total: lines.reduce((n, l) => n + l.total, 0),
  };
}

/** The day in Madrid, as AAAA-MM-DD. */
const madridDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });

const SHORT_MONTH = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sept.", "oct.", "nov.", "dic."];

/**
 * The week (Monday to Sunday) of a day, cut to the month on screen, so each
 * month's drafts cover only its own days: «del 29 al 30 nov.».
 */
export function weekOf(day: string): { key: string; label: string } {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const monday = d - ((date.getUTCDay() + 6) % 7);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = Math.max(monday, 1);
  const to = Math.min(monday + 6, last);
  const name = SHORT_MONTH[m - 1];
  return {
    key: `${y}-${String(m).padStart(2, "0")}-${String(from).padStart(2, "0")}`,
    label: from === to ? `del ${from} ${name}` : `del ${from} al ${to} ${name}`,
  };
}

/** One draft for the month, one per week, or one per order, as the store is set up. */
export function invoiceDrafts(
  data: CommissionMonth,
  period: BillingPeriod,
): InvoiceDraft[] {
  const lines = draftLines(data);
  if (lines.length === 0) return [];
  if (period === "per_order") return lines.map((l) => sum(`Factura de ${l.orderCode}`, [l]));
  if (period === "weekly") {
    const weeks = new Map<string, { label: string; lines: DraftLine[] }>();
    for (const l of lines) {
      const w = weekOf(madridDay(l.deliveredAt));
      const week = weeks.get(w.key) ?? { label: w.label, lines: [] };
      week.lines.push(l);
      weeks.set(w.key, week);
    }
    return [...weeks.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, w]) => sum(`Factura de la semana ${w.label}`, w.lines));
  }
  return [sum("Factura del mes", lines)];
}

export const euros = (c: number) => (c / 100).toFixed(2);
