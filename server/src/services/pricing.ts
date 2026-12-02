/** VAT on repairs to consumers in Spain; rate prices include it. */
export const VAT = 0.21;

export interface PricingRule {
  labourPerHour: number;
  partMarkupPct: number;
  minMarginPct: number;
}

/** Up to the next price ending in 9: 83.40 → 89, 89 → 89, 89.50 → 99. */
export const endIn9 = (v: number) => Math.ceil((v + 1) / 10) * 10 - 1;

/**
 * Suggested price with VAT: the part's cost plus its markup, plus the bench
 * time, plus VAT, rounded up to end in 9. It only suggests: the owner sets
 * the price.
 */
export function suggestPrice(
  cost: number,
  minutes: number | null,
  rule: PricingRule,
): number {
  const net =
    cost * (1 + rule.partMarkupPct / 100) +
    ((minutes ?? 0) / 60) * rule.labourPerHour;
  return endIn9(net * (1 + VAT));
}

/** What is left of a price (with VAT) once VAT and the part are paid. */
export function marginOf(
  price: number,
  cost: number,
  rule: Pick<PricingRule, 'minMarginPct'>,
): { amount: number; pct: number; low: boolean } {
  const net = price / (1 + VAT);
  const amount = Math.round((net - cost) * 100) / 100;
  const pct = net > 0 ? Math.round((amount / net) * 100) : 0;
  return { amount, pct, low: pct < rule.minMarginPct };
}

/**
 * The cost prices are worked out from: what the supplier asks for the part
 * today («Actualizar costes»), or else the average its purchases left.
 */
export function partCost(part: {
  costPrice?: string | null;
  supplierCost?: string | null;
  supplierCostStatus?: string | null;
}): number | null {
  const today =
    part.supplierCostStatus === 'OK' && part.supplierCost != null
      ? Number(part.supplierCost)
      : null;
  if (today !== null && today > 0) return today;
  const average = part.costPrice != null ? Number(part.costPrice) : null;
  return average !== null && average > 0 ? average : null;
}
