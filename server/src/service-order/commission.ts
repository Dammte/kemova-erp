import { CommissionType, PricingModel } from '../stores/entities/store.entity';
import { toCents } from './payment-status';

export interface CommissionSnapshot {
  commissionType: CommissionType | null;
  commissionValue: string | null;
  commissionAmount: string | null;
}

export const NO_COMMISSION: CommissionSnapshot = {
  commissionType: null,
  commissionValue: null,
  commissionAmount: null,
};

/** A commission rule: a percentage of what was paid or a fixed amount. */
export interface CommissionRule {
  type: CommissionType;
  value: string;
}

/**
 * What a rule comes to for an order: a percentage of the order's price, or a
 * fixed amount capped at that price. Daniel, 2026-12-10: Kemova invoices the
 * store what it finished, so the commission goes on the price agreed with the
 * customer, not on what the store has collected. A warranty claim earns
 * nothing. In cents.
 */
export function commissionCents(
  rule: CommissionRule,
  order: { totalPrice?: number | string | null; warrantyOfId?: string | null },
): number {
  if (order.warrantyOfId) return 0;
  const price = Math.max(0, toCents(order.totalPrice));
  return rule.type === CommissionType.PERCENT
    ? Math.round((price * Number(rule.value)) / 100)
    : Math.max(0, Math.min(toCents(rule.value), price));
}

/** A store's commission settings, as the rule needs them. */
export interface StoreCommission {
  isMain: boolean;
  commissionType: CommissionType | null;
  commissionValue: string | null;
  /** Below this price the low rule applies (Daniel, 2026-12-10). */
  commissionLowBelow?: string | null;
  commissionLowType?: CommissionType | null;
  commissionLowValue?: string | null;
}

/**
 * The order's own commission if it has one, else the store's: its low rule
 * when the order's price is under the threshold, its normal one otherwise.
 * Null if none.
 */
export function commissionRule(
  store: StoreCommission,
  order: {
    totalPrice?: number | string | null;
    commissionOverrideType?: CommissionType | null;
    commissionOverrideValue?: string | null;
  },
): CommissionRule | null {
  if (store.isMain) return null;
  if (order.commissionOverrideType && order.commissionOverrideValue != null) {
    return {
      type: order.commissionOverrideType,
      value: order.commissionOverrideValue,
    };
  }
  if (!store.commissionType || store.commissionValue === null) return null;
  if (
    store.commissionLowBelow != null &&
    store.commissionLowType &&
    store.commissionLowValue != null &&
    toCents(order.totalPrice) < toCents(store.commissionLowBelow)
  ) {
    return { type: store.commissionLowType, value: store.commissionLowValue };
  }
  return { type: store.commissionType, value: store.commissionValue };
}

/**
 * What a partner store earns for an order when it is finished, frozen on the
 * order. The workshop, or a store without a commission, gets none.
 */
export function commissionFor(
  store: StoreCommission,
  order: {
    totalPrice?: number | string | null;
    warrantyOfId?: string | null;
    commissionOverrideType?: CommissionType | null;
    commissionOverrideValue?: string | null;
  },
): CommissionSnapshot {
  const rule = commissionRule(store, order);
  if (!rule) return NO_COMMISSION;
  return {
    commissionType: rule.type,
    commissionValue: rule.value,
    commissionAmount: (commissionCents(rule, order) / 100).toFixed(2),
  };
}

/**
 * A finished order whose price changes: its frozen rule applied to the price
 * now. Null when the order has no frozen commission.
 */
export function recountedCommission(order: {
  commissionType?: CommissionType | null;
  commissionValue?: string | null;
  totalPrice?: number | string | null;
  warrantyOfId?: string | null;
}): string | null {
  if (!order.commissionType || order.commissionValue == null) return null;
  const rule = { type: order.commissionType, value: order.commissionValue };
  return (commissionCents(rule, order) / 100).toFixed(2);
}

/** «20,00 €», «15 %», or «sin comisión», for the order's history. */
export function ruleText(rule: CommissionRule | null): string {
  if (!rule) return 'sin comisión';
  const n = Number(rule.value);
  return rule.type === CommissionType.PERCENT
    ? `${n.toLocaleString('es-ES', { maximumFractionDigits: 2 })} %`
    : `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

/** GET /service-orders/:id/commission. */
export interface OrderCommissionView {
  /** Whether the order is a partner store's (the workshop's have none). */
  partner: boolean;
  /** The store's model when the order was created. */
  pricingModel: PricingModel;
  /** B2B orders: what Kemova invoices (with VAT), once finished. */
  kemovaAmount: string | null;
  /** The store's commission, the default. */
  store: CommissionRule | null;
  /** This order's own, when set. */
  override: CommissionRule | null;
  /** The rule that counts: frozen when finished, else override or store. */
  applied: CommissionRule | null;
  /** What it comes to, in euros («12.50»). */
  amount: string | null;
  /** Finished: the amount is the one frozen on the order. */
  frozen: boolean;
  /** Why it can no longer change, or null. */
  locked: string | null;
}
