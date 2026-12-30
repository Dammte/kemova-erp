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

/** How a rate's price breaks down (Daniel, 2026-12-05). Amounts before VAT unless said. */
export interface RateBreakdown {
  /** The price with VAT, as the customer pays it. */
  price: number;
  /** The price without VAT: what the business keeps before costs. */
  net: number;
  vat: number;
  /** The part: the linked stock part, or the one the rate was priced with. */
  part: {
    cost: number;
    ref: string | null;
    from: 'inventario' | 'tarifa';
  } | null;
  labour: { minutes: number; perHour: number; amount: number } | null;
  /** The month's fixed costs shared out per repair. */
  fixed: number;
  /** What is left after the part, the bench time and the fixed costs. */
  profit: number;
  /** Profit over the price without VAT, in percent. */
  pct: number;
  low: boolean;
}

const cents = (n: number) => Math.round(n * 100) / 100;

export function breakdownOf(
  price: number,
  part: RateBreakdown['part'],
  minutes: number | null,
  rule: Pick<PricingRule, 'labourPerHour' | 'minMarginPct'> & {
    fixedCostPerRepair: number;
  },
): RateBreakdown {
  const net = cents(price / (1 + VAT));
  const labour =
    minutes !== null && minutes > 0
      ? {
          minutes,
          perHour: rule.labourPerHour,
          amount: cents((minutes / 60) * rule.labourPerHour),
        }
      : null;
  const fixed = cents(rule.fixedCostPerRepair);
  const profit = cents(net - (part?.cost ?? 0) - (labour?.amount ?? 0) - fixed);
  const pct = net > 0 ? Math.round((profit / net) * 100) : 0;
  return {
    price,
    net,
    vat: cents(price - net),
    part,
    labour,
    fixed,
    profit,
    pct,
    low: pct < rule.minMarginPct,
  };
}

/**
 * What a partner store on the B2B model pays and keeps for a rate (Daniel,
 * 2026-12-29). Kemova invoices the B2B price plus VAT; the store keeps what
 * is left of the recommended price once VAT and that are paid.
 */
export interface RateB2b {
  /** What Kemova invoices, before VAT. */
  net: number;
  /** The same with VAT, as it shows on the invoice. */
  gross: number;
  /** The recommended price without VAT minus the B2B price: the store's margin. */
  storeMargin: number;
  /** Store margin over the B2B price, in percent. */
  storeMarginPct: number;
  /** The store would lose money at the recommended price. */
  negative: boolean;
  /** What Kemova keeps after the part and the bench time; null without a cost. */
  kemovaMargin: number | null;
}

export function b2bOf(
  b2bNet: number,
  price: number,
  kemovaCost: number | null,
): RateB2b {
  const net = cents(b2bNet);
  const storeMargin = cents(price / (1 + VAT) - net);
  return {
    net,
    gross: cents(net * (1 + VAT)),
    storeMargin,
    storeMarginPct: net > 0 ? Math.round((storeMargin / net) * 100) : 0,
    negative: storeMargin < 0,
    kemovaMargin: kemovaCost === null ? null : cents(net - kemovaCost),
  };
}

/**
 * What a B2B store itself may read of a rate's B2B price: what it pays and
 * what it keeps. Kemova's own margin is never part of it.
 */
export type StoreRateB2b = Omit<RateB2b, 'kemovaMargin'>;

export function storeB2bView(b2b: RateB2b): StoreRateB2b {
  return {
    net: b2b.net,
    gross: b2b.gross,
    storeMargin: b2b.storeMargin,
    storeMarginPct: b2b.storeMarginPct,
    negative: b2b.negative,
  };
}
