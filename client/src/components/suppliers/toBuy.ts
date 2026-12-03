import type { OrderPartLine } from "@/components/orders/PartOrderSection";

/** GET /api/part-orders?toBuy=true: what the list shows of each part. */
export interface PartToBuy extends OrderPartLine {
  orderId: string;
  orderCode: string;
  purchasedAt: string | null;
}

export interface ToBuyGroup {
  provider: string;
  parts: PartToBuy[];
}

const NO_PROVIDER = "Sin proveedor";

/** One group per supplier, by name, those without a supplier last. */
export function groupByProvider(parts: PartToBuy[]): ToBuyGroup[] {
  const groups = new Map<string, PartToBuy[]>();
  for (const p of parts) {
    const key = p.provider?.trim() || NO_PROVIDER;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.entries()]
    .map(([provider, list]) => ({ provider, parts: list }))
    .sort((a, b) =>
      a.provider === NO_PROVIDER ? 1 : b.provider === NO_PROVIDER ? -1 : a.provider.localeCompare(b.provider, "es"),
    );
}

/**
 * «Copiar lista»: plain text to paste in a note or a message, one line per
 * part with what is needed to find it on the supplier's website.
 */
export function listText(group: ToBuyGroup): string {
  const units = group.parts.reduce((n, p) => n + p.quantity, 0);
  return [
    `Comprar en ${group.provider} (${units} ${units === 1 ? "pieza" : "piezas"}):`,
    ...group.parts.map((p) =>
      [`- ${p.quantity} × ${p.partName}`, p.supplierRef ? `ref. ${p.supplierRef}` : null, p.supplierUrl, `orden ${p.orderCode}`]
        .filter(Boolean)
        .join(" · "),
    ),
  ].join("\n");
}
