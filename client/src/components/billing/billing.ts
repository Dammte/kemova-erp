import type { DocTone } from "@/components/ui";
import { VAT_PCT } from "@/components/shipments/invoiceDraftModel";

export type ReportStatus = "review" | "ready" | "registered";

export const STATUS_LABEL: Record<ReportStatus | "none", string> = {
  none: "Sin abrir",
  review: "En revisión",
  ready: "Listo para Odoo",
  registered: "Registrado en Odoo",
};

/** Design R5 D: the report's chip. */
export const STATUS_TONE: Record<ReportStatus | "none", DocTone> = {
  none: "draft",
  review: "draft",
  ready: "pending",
  registered: "done",
};

/** Design R5 D·5.8: the usual reasons to leave an order out; «Otro» asks for the text. */
export const LEAVE_OUT_REASONS = [
  "Ya facturada aparte",
  "Error en el cobro",
  "Garantía: no se factura",
  "Otro",
] as const;

/** GET /api/invoice-reports?month=: one order of a store's month. */
export interface ReportLine {
  orderId: string;
  orderCode: string;
  /** The day the workshop finished it (Daniel, 2026-12-10). */
  finishedAt: string;
  device: string | null;
  /** The order's price, with VAT. */
  price: string;
  commissionAmount: string;
  /**
   * How the order was priced; «b2b»: Kemova invoices the B2B price and
   * `commissionAmount` is just the price minus that (negative if the store
   * charged less). Missing on old responses: commission.
   */
  pricingModel?: "commission" | "b2b";
  /** The price minus the store's commission. */
  toKenova: string;
  excluded: { reason: string } | null;
  /**
   * A correction line (Daniel, 2026-12-12), not an order: `price` is its
   * signed amount, `orderId` its own id.
   */
  adjustment?: { description: string; orderId: string | null } | null;
}

/** GET /api/invoice-reports?month=: a partner store's month, opened or not. */
export interface InvoiceReport {
  id: string | null;
  /** taxId: the store's NIF; the Odoo sheet cannot go without it. */
  store: { id: string; name: string; taxId?: string | null };
  month: string;
  status: ReportStatus | null;
  lines: ReportLine[];
  orders: number;
  collected: string;
  commission: string;
  toKenova: string;
  odooRef: string | null;
  note: string | null;
  readyAt: string | null;
  registeredAt: string | null;
}

/** GET /api/invoice-reports/history. */
export interface ReportSummary {
  id: string;
  store: { id: string; name: string };
  month: string;
  status: ReportStatus;
  odooRef: string | null;
  orders: number | null;
  toKenova: string | null;
}

/** «2026-11» → «noviembre de 2026». */
export function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("es-ES", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The month before `month`, AAAA-MM. */
export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export type PeriodKind = "month" | "week" | "order";

const DAY = 86_400_000;
const WEEK_KEY = /^(\d{4})-W(\d{2})$/;

/** Monday of ISO week 1 of `year`, in ms (UTC). */
function week1Monday(year: number): number {
  const jan4 = Date.UTC(year, 0, 4);
  return jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY;
}

export const isWeekKey = (key: string) => WEEK_KEY.test(key);

/** The ISO week (AAAA-Www) that `date` falls in. */
export function weekOf(date: Date): string {
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  // The ISO year of a date is the one of its Thursday.
  const thursday = day + (3 - ((new Date(day).getUTCDay() + 6) % 7)) * DAY;
  const year = new Date(thursday).getUTCFullYear();
  const week = Math.floor((thursday - week1Monday(year)) / (7 * DAY)) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export const currentWeek = () => weekOf(new Date());

/** The ISO week `by` weeks away from `key` (negative: earlier). */
export function shiftWeek(key: string, by: number): string {
  const m = WEEK_KEY.exec(key)!;
  const start = week1Monday(Number(m[1])) + (Number(m[2]) - 1 + by) * 7 * DAY;
  const d = new Date(start);
  return weekOf(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** «2026-W51» → «semana 51 · 14–20 dic 2026». */
export function weekName(key: string): string {
  const m = WEEK_KEY.exec(key)!;
  const from = week1Monday(Number(m[1])) + (Number(m[2]) - 1) * 7 * DAY;
  const fmt = (ms: number, year: boolean) =>
    new Date(ms).toLocaleDateString("es-ES", {
      day: "numeric",
      month: "short",
      ...(year ? { year: "numeric" } : {}),
      timeZone: "UTC",
    });
  return `semana ${Number(m[2])} · ${fmt(from, false)} – ${fmt(from + 6 * DAY, true)}`;
}

/** A period's name: the month or the week it stands for. */
export const periodName = (key: string) =>
  isOrderKey(key)
    ? `orden ${key.slice(2)}`
    : isWeekKey(key)
      ? weekName(key)
      : monthName(key);

/** «O-KE-0042»: the invoice of one order. */
export const isOrderKey = (key: string) => key.startsWith("O-");

/** GET /api/invoice-reports/pending-orders: a finished order nobody invoiced yet. */
export interface PendingOrder {
  orderId: string;
  orderCode: string;
  storeId: string;
  storeName: string;
  price: string;
  finishedAt: string;
}

const cell = (v: string) =>
  /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
const comma = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/**
 * The invoice's foot in cents: base and VAT rounded per line, as Odoo does,
 * so it matches the sheet.
 */
export function invoiceTotals(r: InvoiceReport): {
  base: number;
  vat: number;
  total: number;
} {
  let base = 0;
  let total = 0;
  for (const l of r.lines) {
    if (l.excluded) continue;
    const t = Math.round(Number(l.toKenova) * 100);
    base += Math.round((t * 100) / (100 + VAT_PCT));
    total += t;
  }
  return { base, vat: total - base, total };
}

/**
 * Daniel, 2026-12-18: the numbers under the invoice, for looking at: what is
 * billed, what was left out, and both together (what the invoice would be if
 * nothing were left out). Corrections count in the invoice total only: they
 * are not orders. Everything in cents.
 */
export interface InvoiceSummary {
  billed: { orders: number; price: number; commission: number; total: number };
  left: { orders: number; price: number; commission: number; total: number };
  /** Billed and left out together. */
  all: { orders: number; price: number; commission: number; total: number };
}

export function invoiceSummary(r: InvoiceReport): InvoiceSummary {
  const sum = (lines: ReportLine[]) => ({
    orders: lines.filter((l) => !l.adjustment).length,
    price: lines.filter((l) => !l.adjustment).reduce((a, l) => a + Math.round(Number(l.price) * 100), 0),
    commission: lines
      .filter((l) => !l.adjustment)
      .reduce((a, l) => a + Math.round(Number(l.commissionAmount) * 100), 0),
    total: lines.reduce((a, l) => a + Math.round(Number(l.toKenova) * 100), 0),
  });
  const billed = sum(r.lines.filter((l) => !l.excluded));
  const left = sum(r.lines.filter((l) => l.excluded));
  return {
    billed,
    left,
    all: {
      orders: billed.orders + left.orders,
      price: billed.price + left.price,
      commission: billed.commission + left.commission,
      total: billed.total + left.total,
    },
  };
}

/**
 * The report as a sheet to copy into Odoo: one row per invoiced order with
 * its base and VAT (rounded per line, as Odoo does), and the total.
 */
export function reportCsv(r: InvoiceReport): string {
  const head = "orden;fecha;equipo;precio;comision;base;iva;total";
  let base = 0;
  let vat = 0;
  const rows = r.lines
    .filter((l) => !l.excluded)
    .map((l) => {
      const total = Math.round(Number(l.toKenova) * 100);
      const b = Math.round((total * 100) / (100 + VAT_PCT));
      base += b;
      vat += total - b;
      return [
        cell(l.orderCode),
        l.finishedAt.slice(0, 10),
        cell(l.adjustment?.description ?? l.device ?? ""),
        comma(Math.round(Number(l.price) * 100)),
        comma(Math.round(Number(l.commissionAmount) * 100)),
        comma(b),
        comma(total - b),
        comma(total),
      ].join(";");
    });
  const sum = [
    "Total",
    "",
    "",
    "",
    "",
    comma(base),
    comma(vat),
    comma(base + vat),
  ].join(";");
  return `﻿${[head, ...rows, sum].join("\r\n")}\r\n`;
}

const quoted = (v: string) =>
  /[,"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
const dot = (v: string) => (Math.round(Number(v) * 100) / 100).toFixed(2);

/**
 * The report in the format of the Odoo importer on the PC
 * (importar_ordenes.py): comma separated, decimal point, one row per
 * invoiced order with its price and the store's commission; Odoo invoices
 * the difference, VAT included. The importer still calls the price column
 * «cobrado». null while the store has no
 * NIF, because Odoo finds the customer by it.
 */
export function odooCsv(r: InvoiceReport): string | null {
  const nif = r.store.taxId?.trim();
  if (!nif) return null;
  const head =
    "tienda_cif,mes,orden,fecha,dispositivo,descripcion,cobrado,comision";
  const rows = r.lines
    .filter((l) => !l.excluded)
    .map((l) =>
      [
        quoted(nif),
        r.month,
        quoted(l.orderCode),
        l.finishedAt.slice(0, 10),
        quoted(l.adjustment ? "" : (l.device ?? "")),
        quoted(
          l.adjustment
            ? `Corrección: ${l.adjustment.description}`
            : l.device
              ? `Reparación ${l.device}${l.pricingModel === "b2b" ? " (tarifa B2B)" : ""}`
              : `Reparación${l.pricingModel === "b2b" ? " (tarifa B2B)" : ""}`,
        ),
        dot(l.price),
        dot(l.commissionAmount),
      ].join(","),
    );
  return `${[head, ...rows].join("\r\n")}\r\n`;
}
