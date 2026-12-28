/** «Proveedores › Pedidos»: the orders read from the suppliers' websites. */
import { formatEur } from "@/lib/format";

export type OrderState = "PENDIENTE" | "RECIBIDO" | "DESCARTADO" | "ANTERIOR";

export const STATE_LABEL: Record<OrderState, string> = {
  PENDIENTE: "Pendiente de recibir",
  RECIBIDO: "Recibido",
  DESCARTADO: "Descartado",
  ANTERIOR: "Anterior al ERP",
};

/** The filter's order: what needs doing first. */
export const STATES: OrderState[] = ["PENDIENTE", "RECIBIDO", "DESCARTADO", "ANTERIOR"];

export interface SupplierOrderLine {
  id: string;
  position: number;
  description: string;
  ref: string | null;
  productUrl: string | null;
  quantity: number;
  unitPrice: string | null;
  lineTotal: string | null;
}

/** GET /api/supplier-orders (items) and /api/supplier-orders/:id (with lines). */
export interface SupplierOrder {
  id: string;
  supplierId: string;
  supplier: { id: string; name: string };
  /** «WEB» read from the supplier's website, «MANUAL» typed in the ERP. */
  source: "WEB" | "MANUAL";
  externalId: string | null;
  reference: string;
  orderDate: string | null;
  total: string | null;
  payment: string | null;
  supplierStatus: string | null;
  invoiceUrl: string | null;
  detailUrl: string | null;
  /** Carriage before tax, and the VAT % of the order's invoice. */
  shipping: string;
  vatPct: string;
  /** False when it was only counted in Finanzas, without entering stock. */
  inStock: boolean;
  state: OrderState;
  linesReadAt: string | null;
  createdAt: string;
  /** Set once received through «Revisar y recibir». */
  receivedAt?: string | null;
  receivedBy?: { id: string; fullName: string } | null;
  lines?: SupplierOrderLine[];
}

export interface OrderPage {
  items: SupplierOrder[];
  total: number;
  page: number;
  pageSize: number;
  counts: Partial<Record<OrderState, number>>;
}

/** POST /api/suppliers/:id/sync. */
export interface SyncResult {
  added: number;
  updated: number;
  waiting: number;
  firstSync: boolean;
}

/** «2026-11-25» → «25/11/2026». */
export const shortDate = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");
export const money = (v: string | null) => (v === null ? "—" : formatEur(Number(v)));

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** What «Sincronizar» did, in one sentence. */
export function syncSummary(r: SyncResult): string {
  if (r.firstSync) {
    return r.added
      ? `${plural(r.added, "pedido guardado", "pedidos guardados")} como «Anterior al ERP»: ya estaban en su historial. Los que compres a partir de ahora entrarán como pendientes de recibir.`
      : "Su historial está vacío. Los pedidos que compres entrarán como pendientes de recibir.";
  }
  const parts = [
    r.added ? `${plural(r.added, "pedido nuevo", "pedidos nuevos")}, pendientes de recibir` : "Ningún pedido nuevo",
    r.updated ? `${plural(r.updated, "pedido actualizado", "pedidos actualizados")} (estado o factura del proveedor)` : "",
  ].filter(Boolean);
  const rest = r.waiting
    ? ` Quedan ${plural(r.waiting, "pedido", "pedidos")} por traer: vuelve a pulsar «Sincronizar ahora».`
    : "";
  return `${parts.join(". ")}.${rest}`;
}

/** Sum of the lines, to compare with the order's total. */
export function linesTotal(lines: SupplierOrderLine[]): number {
  return lines.reduce((sum, l) => sum + Number(l.lineTotal ?? Number(l.unitPrice ?? 0) * l.quantity), 0);
}

/** A price or quantity typed as «12,5» → «12.5», or null when it is not a valid amount. */
export function parseAmount(text: string, decimals: number): string | null {
  const t = text.trim().replace(/\s|€/g, "").replace(",", ".");
  return new RegExp(`^\\d{1,8}(\\.\\d{1,${decimals}})?$`).test(t) ? t : null;
}

export interface ManualLineText {
  description: string;
  ref: string;
  quantity: string;
  unitPrice: string;
}

/** Totals of a typed order, so the form shows what Finanzas will count. */
export function manualTotals(lines: ManualLineText[], shippingText: string, vatPct: number) {
  const parts = lines.reduce((sum, l) => {
    const q = Number(l.quantity);
    const p = parseAmount(l.unitPrice, 4);
    return sum + (Number.isInteger(q) && q > 0 && p !== null ? Math.round(Number(p) * q * 100) : 0);
  }, 0);
  const ship = Math.round(Number(parseAmount(shippingText, 2) ?? 0) * 100);
  const net = parts + ship;
  const vat = Math.round((net * vatPct) / 100);
  return { net: net / 100, vat: vat / 100, gross: (net + vat) / 100 };
}

/** Why the typed order cannot be saved yet, or undefined when it can. */
export function manualProblem(reference: string, lines: ManualLineText[], shippingText: string): string | undefined {
  if (!reference.trim()) return "Escribe el número de factura o de pedido.";
  if (lines.length === 0) return "Añade al menos una línea.";
  if (lines.some((l) => !l.description.trim())) return "Cada línea necesita una descripción.";
  if (lines.some((l) => !/^\d+$/.test(l.quantity.trim()) || Number(l.quantity) < 1))
    return "Revisa las cantidades: números enteros desde 1.";
  if (lines.some((l) => parseAmount(l.unitPrice, 4) === null)) return "Revisa los precios por unidad (sin IVA).";
  if (shippingText.trim() && parseAmount(shippingText, 2) === null)
    return "Revisa el envío: es un importe con 2 decimales como máximo.";
  return undefined;
}
