import { VAT } from '../services/pricing';
import { PricingModel } from '../stores/entities/store.entity';
import { commissionCents, type CommissionRule } from './commission';
import { OrderLineKind } from './entities/order-line.entity';
import { toCents } from './payment-status';

/** What the B2B sum needs of an order line. */
export interface B2bLine {
  kind: OrderLineKind;
  unitPrice: string | number;
  quantity: number;
  /** Before VAT; null: no B2B price, the store's commission applies. */
  b2bUnitPrice: string | number | null;
}

/** The B2B price of one unit with VAT, in cents, rounded as the invoice does. */
export const b2bGrossCents = (net: string | number): number =>
  Math.round(toCents(net) * (1 + VAT));

/**
 * The store's commission for the part of the order that has no B2B price,
 * given that part's price (so its «low price» rule can apply).
 */
export type FallbackRule = (price: number) => CommissionRule | null;

/**
 * What Kemova invoices for a B2B order, with VAT, in cents (Daniel,
 * 2026-12-29). Every line with a B2B price is invoiced at it, whatever the
 * store charged; a line with none (a free line, a rate without B2B price)
 * is invoiced at the price the store charged minus the store's fallback
 * commission, like on a commission store. «Ajuste» lines (discounts or
 * extras the store agreed with the customer) never reach Kemova's invoice:
 * they come out of, or go into, the store's margin. A warranty claim is
 * invoiced as it is priced, normally nothing.
 */
export function kemovaCents(
  order: { totalPrice?: number | string | null; warrantyOfId?: string | null },
  lines: B2bLine[],
  fallback: FallbackRule,
): number {
  if (order.warrantyOfId) return Math.max(0, toCents(order.totalPrice));
  let b2b = 0;
  let uncovered = 0;
  for (const l of lines) {
    if (l.kind !== OrderLineKind.SERVICE) continue;
    if (l.b2bUnitPrice !== null && l.b2bUnitPrice !== undefined) {
      b2b += b2bGrossCents(l.b2bUnitPrice) * l.quantity;
    } else {
      uncovered += Math.max(0, toCents(l.unitPrice)) * l.quantity;
    }
  }
  const rule = uncovered > 0 ? fallback(uncovered / 100) : null;
  const fee = rule ? commissionCents(rule, { totalPrice: uncovered / 100 }) : 0;
  return b2b + uncovered - fee;
}

/** A B2B order's frozen amounts: what Kemova invoices and what the store keeps. */
export interface B2bAmounts {
  kemovaAmount: string;
  commissionAmount: string;
}

/**
 * Both amounts for the price the order has now. The store's share is what
 * it charged minus what Kemova invoices, so it is negative when the store
 * charged less than the B2B price: that discount is the store's, never
 * Kemova's.
 */
export function b2bAmounts(
  order: { totalPrice?: number | string | null; warrantyOfId?: string | null },
  lines: B2bLine[],
  fallback: FallbackRule,
): B2bAmounts {
  const kemova = kemovaCents(order, lines, fallback);
  return {
    kemovaAmount: (kemova / 100).toFixed(2),
    commissionAmount: ((toCents(order.totalPrice) - kemova) / 100).toFixed(2),
  };
}

export const isB2b = (order: { pricingModel?: PricingModel | null }) =>
  order.pricingModel === PricingModel.B2B;
