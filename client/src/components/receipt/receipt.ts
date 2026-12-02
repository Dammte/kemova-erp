import { METHOD_LABEL, type OrderDetail, type OrderPayment } from "@/components/orders/orderDetail";

/** GET /api/stores/:id, the fields the printouts use. */
export interface ReceiptStore {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  legalName: string | null;
  taxId: string | null;
  warrantyDays: number;
}

export type ReceiptFormat = "ticket" | "a4";

/** Design 4: the quote stays valid this long from the receipt's date. */
export const QUOTE_DAYS = 30;

const n = (v: string | number | null | undefined) => Number(v ?? 0);

/**
 * Header lines under the brand: who provides the service (legal name and NIF,
 * on every printout the customer takes) and how to reach it. Empty data is
 * left out, never printed blank. The narrow ticket puts the address alone.
 */
export function storeLines(store: ReceiptStore | null, format: ReceiptFormat): string[] {
  if (!store) return [];
  const legal = [store.legalName, store.taxId && `NIF ${store.taxId}`].filter(Boolean).join(" · ");
  const reach = [store.phone && `Tel. ${store.phone}`, store.email].filter(Boolean).join(" · ");
  const lines =
    format === "a4"
      ? [legal, [store.address, reach].filter(Boolean).join(" · ")]
      : [legal, store.address, reach];
  return lines.filter((l): l is string => Boolean(l));
}

/** Total, what was paid on account and how, and what is still owed. */
export function receiptMoney(order: OrderDetail, payments: OrderPayment[]) {
  const total = n(order.totalPrice);
  const paid = n(order.amountPaid);
  const methods = [...new Set(payments.filter((p) => p.kind === "charge").map((p) => METHOD_LABEL[p.method]))];
  return { total, paid, pending: Math.max(0, n(order.balance ?? total - paid)), methods };
}

/** "Lucía Fernández O." on the narrow ticket, the full name on A4. */
export function clientName(c: OrderDetail["client"], format: ReceiptFormat): string {
  const last = (c.lastName ?? "").trim();
  if (!last) return c.firstName;
  if (format === "a4") return `${c.firstName} ${last}`;
  const [first, ...rest] = last.split(/\s+/);
  return [c.firstName, first, ...rest.map((w) => `${w[0]}.`)].join(" ");
}
