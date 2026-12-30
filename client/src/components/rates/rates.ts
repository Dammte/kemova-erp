import { formatEur } from "@/lib/format";
import { qualityLabel, qualityRank, type PartQuality, type ScreenType } from "@/lib/qualities";

/** GET /api/services/rates: one price list entry. */
export interface RateRow {
  id: string;
  name: string;
  category: string | null;
  price: string;
  /** A hypothetical price nobody has set yet («Orientativo»). */
  estimated?: boolean;
  estimatedTime: string | null;
  quality: PartQuality | null;
  /** A notice next to the quality, e.g. «remanufacturada» on an «original» rate. */
  qualityNote?: string | null;
  model: { id: string; name: string; brand: string | null; screenType?: ScreenType } | null;
  /** Only for partners; null when hidden or no part is linked. */
  stock: { units: number; low: boolean } | null;
  /** Only for the owner: what is left after VAT and the part; null without a cost. */
  margin?: { amount: number; pct: number; low: boolean } | null;
  /** Only for the owner: how the price splits into VAT, part, bench time, fixed costs and profit. */
  breakdown?: RateBreakdown | null;
  /** Only for the owner: the B2B price and what it leaves each side; null without one. */
  b2b?: RateB2b | null;
}

/** What a store on the B2B model pays and keeps for a rate (euros). */
export interface RateB2b {
  /** What Kemova invoices, before VAT. */
  net: number;
  /** The same with VAT. */
  gross: number;
  /** Recommended price without VAT minus the B2B price. */
  storeMargin: number;
  storeMarginPct: number;
  /** The store would lose money at the recommended price. */
  negative: boolean;
  /** What Kemova keeps after the part; owner only, null without a part cost. */
  kemovaMargin?: number | null;
}

/** What a store on the B2B model reads under a rate (Daniel, 2026-12-29). */
export function storeB2bLines(b: RateB2b, price: number): BreakdownLine[] {
  return [
    { label: "Precio recomendado al cliente (con IVA)", amount: formatEur(price), kind: "total" },
    { label: "Tu precio B2B (sin IVA)", amount: formatEur(b.net), kind: "total" },
    { label: "Kemova te factura (con IVA)", amount: formatEur(b.gross), kind: "note" },
    {
      label: `Tu margen al precio recomendado (${b.storeMarginPct} % del B2B)`,
      amount: formatEur(b.storeMargin),
      kind: b.negative ? "minus" : "result",
    },
  ];
}

/** «Tienda B2B»: what the store pays, and what each side keeps (Daniel, 2026-12-29). */
export function b2bLines(b: RateB2b): BreakdownLine[] {
  const lines: BreakdownLine[] = [
    { label: "Precio B2B (sin IVA)", amount: formatEur(b.net), kind: "total" },
    { label: "Factura a la tienda (con IVA)", amount: formatEur(b.gross), kind: "note" },
    {
      label: `Margen de la tienda (${b.storeMarginPct} % del B2B)`,
      amount: formatEur(b.storeMargin),
      kind: b.negative ? "minus" : "note",
    },
  ];
  if (b.kemovaMargin !== null) lines.push({ label: "Te queda tras la pieza (sin mano de obra)", amount: formatEur(b.kemovaMargin), kind: "result" });
  return lines;
}

/** GET /api/services/rates: the owner's view of one price, every amount in euros. */
export interface RateBreakdown {
  price: number;
  net: number;
  vat: number;
  /** Before VAT: the linked stock part, or the one the rate was priced with. */
  part: { cost: number; ref: string | null; from: "inventario" | "tarifa" } | null;
  labour: { minutes: number; perHour: number; amount: number } | null;
  fixed: number;
  profit: number;
  pct: number;
  low: boolean;
}

/** One line of «Desglose del precio»: a label, an amount, and whether it is taken off. */
export interface BreakdownLine {
  label: string;
  amount: string;
  kind: "total" | "minus" | "note" | "result";
}

/** Design for Daniel (2026-12-05): tapping a rate shows what its price is made of. */
export function breakdownLines(b: RateBreakdown): BreakdownLine[] {
  const minus = (n: number) => `−${formatEur(n)}`;
  const lines: BreakdownLine[] = [
    { label: "Precio al cliente (con IVA)", amount: formatEur(b.price), kind: "total" },
    { label: "IVA 21 %", amount: minus(b.vat), kind: "minus" },
    { label: "Precio sin IVA", amount: formatEur(b.net), kind: "total" },
  ];
  if (b.part) {
    const ref = b.part.ref ? ` ${b.part.ref}` : "";
    const from = b.part.from === "inventario" ? "del inventario" : "de la tarifa";
    lines.push({ label: `Pieza${ref} (${from}, sin IVA)`, amount: minus(b.part.cost), kind: "minus" });
  } else {
    lines.push({ label: "Pieza: sin coste guardado", amount: "—", kind: "note" });
  }
  if (b.labour) {
    lines.push({
      label: `Mano de obra (${b.labour.minutes} min a ${formatEur(b.labour.perHour)}/h)`,
      amount: minus(b.labour.amount),
      kind: "minus",
    });
  } else {
    lines.push({ label: "Mano de obra: sin minutos de trabajo", amount: "—", kind: "note" });
  }
  if (b.fixed > 0) lines.push({ label: "Consumibles y gastos fijos", amount: minus(b.fixed), kind: "minus" });
  lines.push({ label: `Te queda (${b.pct} % del precio sin IVA)`, amount: formatEur(b.profit), kind: "result" });
  return lines;
}

/** One repair for one model, with a price for each part quality offered. */
export interface RateGroup {
  key: string;
  /** "Cambio de pantalla"; the category, or the service name when there is none. */
  repair: string;
  model: RateRow["model"];
  /** The rates with a quality, from the cheapest quality to the best. */
  options: RateRow[];
  /** A rate with no quality (a check-up, a cleaning). */
  single: RateRow | null;
  estimatedTime: string | null;
}

/** The rate of one quality in a group. */
export const optionOf = (g: RateGroup, q: PartQuality): RateRow | null =>
  g.options.find((r) => r.quality === q) ?? null;

/** Design 2.3: rows of the same model and repair go together, one per quality. */
export function groupRates(rows: RateRow[]): RateGroup[] {
  const groups = new Map<string, RateGroup>();
  for (const r of rows) {
    const repair = r.category?.trim() || r.name;
    const key = `${r.model?.id ?? "-"}|${repair.toLowerCase()}`;
    const g =
      groups.get(key) ?? ({ key, repair, model: r.model, options: [], single: null, estimatedTime: null } as RateGroup);
    if (!r.quality) g.single ??= r;
    else if (!g.options.some((o) => o.quality === r.quality)) g.options.push(r);
    g.estimatedTime ??= r.estimatedTime;
    groups.set(key, g);
  }
  for (const g of groups.values()) g.options.sort((a, b) => qualityRank(a.quality) - qualityRank(b.quality));
  return [...groups.values()];
}

/** Which price the WhatsApp text quotes: every quality, or one. */
export type Choice = "all" | PartQuality;

/** What a group can offer: "all" only when it has more than one quality. */
export function choicesFor(g: RateGroup): Choice[] {
  const one = g.options.map((r) => r.quality as PartQuality);
  return one.length > 1 ? ["all", ...one] : one;
}

/** «89 €, 139 € o 229 €» style list: «a, b o c». */
const orList = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} o ${items[items.length - 1]}`;

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const money = (r: RateRow) => formatEur(Number(r.price));

/** True when the part of the quoted price is on the shelf (partners only know it). */
function inStock(rows: (RateRow | null)[]): boolean {
  return rows.some((r) => r?.stock && r.stock.units > 0);
}

/**
 * The message pasted into WhatsApp. Design 2.3 with the "Precio" template; the
 * 30 days come from RD 58/1988. Never mentions stock counts, only "puede estar hoy".
 */
export function whatsappText(g: RateGroup, choice: Choice, validDays = 30): string {
  // "Batería" or "Cambio de pantalla" have different genders: no article needed.
  const intro = g.model ? `Hola, te paso el precio para tu ${g.model.name}` : "Hola, te paso el precio";
  let price: string;
  let quoted: (RateRow | null)[];
  const withPart = (r: RateRow) => `${money(r)}${r.quality ? ` con pieza ${qualityLabel(r.quality, r.model?.screenType, r.qualityNote).toLowerCase()}` : ""}`;
  if (choice === "all" && g.options.length > 1) {
    price = orList(g.options.map(withPart));
    quoted = g.options;
  } else {
    const r = (choice !== "all" ? optionOf(g, choice) : null) ?? g.single ?? g.options[0] ?? null;
    price = r ? withPart(r) : "";
    quoted = [r];
  }
  const lines = [
    `${intro}: ${lower(g.repair)}, ${price}.`,
    g.estimatedTime ? `Tiempo estimado: ${g.estimatedTime}.` : "",
    inStock(quoted) ? "Tenemos la pieza: puede estar hoy." : "",
  ].filter(Boolean);
  return `${lines.join(" ")}\nPrecio válido ${validDays} días.\nKemova`;
}

const RECENT_KEY = "kenova.ratesRecent";
const RECENT_MAX = 5;

/** The last searches, newest first; a convenience, so failures are silent. */
export function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function pushRecent(list: string[], query: string): string[] {
  const q = query.trim();
  if (q.length < 2) return list;
  const next = [q, ...list.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Only a convenience.
  }
  return next;
}

/** Lower case without accents, so «bateria» finds «Batería». */
export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** The quality the matrix shows: the cheapest («desde») or one; a cell without it shows what there is. */
export type Quality = "desde" | PartQuality;

/** One model (or the general rates) across the repairs. */
export interface MatrixRow {
  key: string;
  model: RateGroup["model"];
  cells: Record<string, RateGroup>;
}

export interface Matrix {
  repairs: string[];
  rows: MatrixRow[];
}

/**
 * Design R3 «Tarifas · matriz»: a row per model, a column per repair. A word
 * of the filter that names a repair («bateria») keeps only those columns; the
 * other words («a54») pick the models. Columns go from the most common repair
 * to the least, and the rates for no model go last as «General».
 */
/** Daniel, 2026-12-10: the repairs asked for most lead, screen then battery. */
const MAIN_REPAIRS = ["pantalla", "bateria"];
export const mainRank = (repair: string) => {
  const i = MAIN_REPAIRS.findIndex((w) => fold(repair).includes(w));
  return i < 0 ? MAIN_REPAIRS.length : i;
};

export function buildMatrix(rows: RateRow[], filter: string): Matrix {
  const groups = groupRates(rows);
  const allRepairs = [...new Set(groups.map((g) => g.repair))];
  const words = fold(filter).split(/\s+/).filter(Boolean);
  const repairWords = words.filter((w) => allRepairs.some((r) => fold(r).includes(w)));
  const modelWords = words.filter((w) => !repairWords.includes(w));

  const byModel = new Map<string, MatrixRow>();
  for (const g of groups) {
    if (!repairWords.every((w) => fold(g.repair).includes(w))) continue;
    const name = g.model ? `${g.model.name} ${g.model.brand ?? ""}` : "general";
    if (!modelWords.every((w) => fold(name).includes(w))) continue;
    const key = g.model?.id ?? "-";
    const row = byModel.get(key) ?? { key, model: g.model, cells: {} };
    row.cells[g.repair] ??= g;
    byModel.set(key, row);
  }
  const found = [...byModel.values()];
  const uses = new Map<string, number>();
  for (const r of found) for (const repair of Object.keys(r.cells)) uses.set(repair, (uses.get(repair) ?? 0) + 1);
  const repairs = [...uses.keys()].sort(
    (a, b) => mainRank(a) - mainRank(b) || uses.get(b)! - uses.get(a)! || a.localeCompare(b, "es"),
  );
  // The server sends models by brand and name; the general rates go last.
  const general = found.filter((r) => !r.model);
  return { repairs, rows: [...found.filter((r) => r.model), ...general] };
}

/** The rate a cell shows for the quality chosen, and whether it fell back. */
export function cellRate(g: RateGroup, quality: Quality): { rate: RateRow | null; fallback: boolean } {
  if (g.single) return { rate: g.single, fallback: false };
  if (quality === "desde") return { rate: g.options[0] ?? null, fallback: false };
  const wanted = optionOf(g, quality);
  if (wanted) return { rate: wanted, fallback: false };
  return { rate: g.options[0] ?? null, fallback: true };
}

/** The qualities that some rate has, cheapest first, for the matrix selector. */
export function qualitiesIn(rows: RateRow[]): PartQuality[] {
  const found = new Set(rows.map((r) => r.quality).filter((q): q is PartQuality => Boolean(q)));
  return [...found].sort((a, b) => qualityRank(a) - qualityRank(b));
}
