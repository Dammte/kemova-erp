import { formatEur } from "@/lib/format";

/**
 * «Coste y margen» (Daniel, 2026-12-02). The same rule as the server's
 * services/pricing.ts: the rate editor works it out while typing.
 */

/** VAT on repairs to consumers in Spain; rate prices include it. */
export const VAT = 0.21;

/**
 * The B2B price Kemova suggests (Daniel, 2026-12-30): the part before VAT plus
 * one standard hour at 20 € before VAT. Fixed costs never enter it. It is only
 * a suggestion: the owner types the real B2B price and may adjust it to the
 * market.
 */
export const B2B_HOURLY = 20;
export const suggestB2b = (partNet: number) =>
  Math.round((partNet + B2B_HOURLY) * 100) / 100;

/** GET /api/services/pricing. */
export interface PricingRule {
  labourPerHour: number;
  partMarkupPct: number;
  minMarginPct: number;
  /** Consumables and the month's fixed costs per repair, before VAT: shown in the breakdown, never in prices. */
  fixedCostPerRepair: number;
}

/** Up to the next price ending in 9: 83.40 → 89, 89 → 89, 89.50 → 99. */
export const endIn9 = (v: number) => Math.ceil((v + 1) / 10) * 10 - 1;

/** The part's cost plus its markup, plus the bench time, plus VAT, ending in 9. */
export function suggestPrice(cost: number, minutes: number | null, rule: PricingRule): number {
  const net = cost * (1 + rule.partMarkupPct / 100) + ((minutes ?? 0) / 60) * rule.labourPerHour;
  return endIn9(net * (1 + VAT));
}

/** What is left of a price (with VAT) once VAT and the part are paid. */
export function marginOf(
  price: number,
  cost: number,
  rule: Pick<PricingRule, "minMarginPct">,
): { amount: number; pct: number; low: boolean } {
  const net = price / (1 + VAT);
  const amount = Math.round((net - cost) * 100) / 100;
  const pct = net > 0 ? Math.round((amount / net) * 100) : 0;
  return { amount, pct, low: pct < rule.minMarginPct };
}

/** «Margen 25,45 € (56 %)». */
export const marginText = (m: { amount: number; pct: number }) => `Margen ${formatEur(m.amount)} (${m.pct} %)`;

/** GET /api/inventory: what a part's cost comes from. */
export interface PartCosts {
  costPrice?: string | null;
  supplierCost?: string | null;
  supplierCostStatus?: string | null;
}

/**
 * As the server's partCost: the supplier's price today («Actualizar costes»)
 * when it was read cleanly, or else the average purchase cost.
 */
export function partCost(p: PartCosts): { cost: number; today: boolean } | null {
  const today = p.supplierCostStatus === "OK" && p.supplierCost != null ? Number(p.supplierCost) : null;
  if (today !== null && today > 0) return { cost: today, today: true };
  const average = p.costPrice != null ? Number(p.costPrice) : null;
  return average !== null && average > 0 ? { cost: average, today: false } : null;
}
