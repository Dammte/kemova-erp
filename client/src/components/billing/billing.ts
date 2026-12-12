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
              ? `Reparación ${l.device}`
              : "Reparación",
        ),
        dot(l.price),
        dot(l.commissionAmount),
      ].join(","),
    );
  return `${[head, ...rows].join("\r\n")}\r\n`;
}
