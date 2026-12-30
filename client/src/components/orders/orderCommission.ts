/** GET /api/service-orders/:id/commission (owner only). */
export type CommissionType = "percent" | "fixed";

export interface CommissionRule {
  type: CommissionType;
  value: string;
}

export interface OrderCommission {
  /** A partner store's order: the workshop's own carry no commission. */
  partner: boolean;
  /** The store's model when the order was created (absent in old answers). */
  pricingModel?: "commission" | "b2b";
  /** B2B orders: what Kemova invoices, with VAT, once finished. */
  kemovaAmount?: string | null;
  /** The store's commission: the default. */
  store: CommissionRule | null;
  /** This order's own, when it has one. */
  override: CommissionRule | null;
  /** The one that counts. */
  applied: CommissionRule | null;
  /** What it comes to («12.50»); frozen once delivered. */
  amount: string | null;
  frozen: boolean;
  /** Why it can no longer change, or null. */
  locked: string | null;
}

const number = (v: string, decimals: number) =>
  Number(v).toLocaleString("es-ES", { minimumFractionDigits: decimals, maximumFractionDigits: 2 });

/** «20,00 € por orden», «15 % de lo cobrado», «Sin comisión». */
export function ruleLabel(rule: CommissionRule | null): string {
  if (!rule) return "Sin comisión";
  return rule.type === "percent" ? `${number(rule.value, 0)} % de lo cobrado` : `${number(rule.value, 2)} € por orden`;
}

/** The line under the rule: what the store keeps, now or once delivered. */
export function amountLine(c: OrderCommission): string | null {
  if (c.amount === null) return null;
  const euros = `${number(c.amount, 2)} €`;
  return c.frozen ? `La tienda se queda ${euros}.` : `Con lo cobrado hasta ahora, la tienda se quedaría ${euros}.`;
}

/** B2B orders: what Kemova invoices and what the store keeps, once finished. */
export function b2bLine(c: OrderCommission): string {
  if (c.kemovaAmount == null || !c.frozen)
    return "Orden B2B: Kemova factura el precio B2B de cada línea más IVA; se cuenta al finalizarla.";
  const kemova = `${number(c.kemovaAmount, 2)} €`;
  const store = c.amount === null ? "" : ` La tienda se queda ${number(c.amount, 2)} €.`;
  return `Orden B2B: Kemova factura ${kemova} (IVA incluido).${store}`;
}
