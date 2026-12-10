/** GET /api/inventory/list (design 3.4 «Repuestos»). */
export type StockStatus = "out" | "low" | "ok";

export interface PartRow {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  brand: string | null;
  model: string | null;
  ubication: string | null;
  provider: string | null;
  stock: number;
  minimalStock: number;
  status: StockStatus;
  salesPrice: string | null;
  costPrice: string | null;
}

export interface PartPage {
  total: number;
  /** No part had every word typed: these are the closest spellings. */
  fuzzy?: boolean;
  page: number;
  pageSize: number;
  rows: PartRow[];
  counts: { all: number; low: number; out: number; byCategory: Record<string, number> };
  /** The whole inventory, for the line under the title (design R3 3.7). */
  summary: { parts: number; low: number; out: number; costValue: string };
  brands: string[];
  providers: string[];
}

/** GET /api/inventory/:id/movements. */
export interface StockLine {
  id: string;
  kind: "initial" | "purchase" | "order" | "adjust";
  quantity: number;
  stockAfter: number;
  note: string | null;
  orderId: string | null;
  orderCode: string | null;
  userName: string | null;
  createdAt: string;
}

export const MOVE_LABEL: Record<StockLine["kind"], string> = {
  initial: "Alta",
  purchase: "Entrada",
  order: "Uso",
  adjust: "Ajuste",
};

/**
 * «Sin stock», «Bajo · mín. 3» or «En stock»: never the colour alone.
 * Below zero (an order finished before the purchase came in): «Faltan 2 · por comprar».
 */
export function stockLabel(p: { status: StockStatus; minimalStock: number; stock?: number }): string {
  if (p.stock !== undefined && p.stock < 0) return `Faltan ${-p.stock} · por comprar`;
  if (p.status === "out") return "Sin stock";
  if (p.status === "low") return `Bajo · mín. ${p.minimalStock}`;
  return "En stock";
}

/** How full the bar is: the minimum sits at half. */
export const stockFill = (stock: number, minimal: number): number =>
  stock <= 0 ? 0 : minimal > 0 ? Math.min(100, Math.round((stock / (minimal * 2)) * 100)) : 100;

/** «PAN» for the thumbnail: the SKU's first part. */
export const skuTag = (sku: string): string => sku.split("-")[0].slice(0, 3).toUpperCase();

/** VAT on parts and repairs in Spain. */
export const VAT = 0.21;

/**
 * A cost with VAT added. Costs are kept without VAT, as on the supplier's
 * invoice: that VAT is recovered in the quarterly return, so it is not a cost.
 */
export const withVat = (cost: string | number): number => Math.round(Number(cost) * (1 + VAT) * 100) / 100;

/**
 * Margin on the sale price, «52 %», or «—» without a sale price. The sale
 * price carries VAT and the cost does not, so VAT comes off the sale first.
 */
export function margin(sale: string | null, cost: string | null): string {
  const s = Number(sale) / (1 + VAT);
  // Without a cost the margin is unknown, not 100 %.
  if (!sale || !s || cost === null || cost === "") return "—";
  return `${Math.round(((s - Number(cost ?? 0)) / s) * 100)} %`;
}

/** «+4» / «−1» with a real minus sign. */
export const signed = (n: number): string => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

/** GET /api/part-orders (design 3.4 «Pedidos»). */
export interface PartOrderRow {
  id: string;
  orderId: string;
  orderCode: string;
  orderStatus: string;
  assignedTo: string | null;
  inventoryId: string | null;
  partName: string;
  provider: string | null;
  quantity: number;
  orderedAt: string;
  expectedAt: string | null;
  receivedAt: string | null;
  receivedBy: string | null;
  waitingDays: number;
  late: boolean;
}

/** «31/10/2026» from «2026-10-31». */
export const formatDate = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** «Sin fecha · 9 días», «31/10/2026» or «31/10/2026 · 2 días tarde». */
export function arrival(p: Pick<PartOrderRow, "expectedAt" | "waitingDays" | "late">): string {
  const days = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;
  if (!p.expectedAt) return `Sin fecha · ${days(p.waitingDays)}`;
  return p.late ? `${formatDate(p.expectedAt)} · retrasado` : formatDate(p.expectedAt);
}

/** GET /api/inventory: every part, for the Excel. */
export interface PartExport {
  sku: string;
  name: string;
  category: string | null;
  brand: string | null;
  model: string | null;
  stock: number | null;
  minimalStock: number | null;
  salesPrice: string | number | null;
  costPrice: string | null;
  ubication: string | null;
  provider: string | null;
  supplierRef?: string | null;
  supplierCost?: string | null;
  supplierCostAt?: string | null;
}

const toNumber = (v: string | number | null) => (v === null || v === "" || Number.isNaN(Number(v)) ? "" : Number(v));

/**
 * «Exportar Excel», the same columns the old /inventory gave. Prices go as
 * numbers so the sheet can add them up.
 */
export function partsSheet(parts: PartExport[]): (string | number)[][] {
  return [
    ["SKU", "Repuesto", "Categoría", "Marca", "Compatible", "Stock", "Mínimo", "Venta (€)", "Coste (€)", "Ubicación", "Proveedor", "Ref. proveedor", "Coste proveedor hoy (€)", "Coste leído"],
    ...parts.map((p) => [
      p.sku,
      p.name,
      p.category ?? "",
      p.brand ?? "",
      p.model ?? "",
      p.stock ?? 0,
      p.minimalStock ?? 0,
      toNumber(p.salesPrice),
      toNumber(p.costPrice),
      p.ubication ?? "",
      p.provider ?? "",
      p.supplierRef ?? "",
      toNumber(p.supplierCost ?? null),
      p.supplierCostAt ? dayLabel(p.supplierCostAt) : "",
    ]),
  ];
}

/** «27/11/2026», the day in Madrid. */
const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));

/** «Inventario_2026-11-27.xlsx». */
export const partsFileName = (today: Date) =>
  `Inventario_${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}.xlsx`;

/** «312 repuestos · 5 bajo mínimo · 3 agotados · valor de coste 6.214,30 €». */
export function summaryLine(sum: PartPage["summary"], eur: (v: string) => string): string {
  return [
    `${sum.parts} ${sum.parts === 1 ? "repuesto" : "repuestos"}`,
    sum.low ? `${sum.low} bajo mínimo` : "",
    sum.out ? `${sum.out} ${sum.out === 1 ? "agotado" : "agotados"}` : "",
    `valor de coste ${eur(sum.costValue)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
