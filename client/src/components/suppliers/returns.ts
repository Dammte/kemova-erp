/** «Proveedores › Devoluciones» (Daniel, 2026-12-06): parts sent back to a supplier. */
import type { DocTone } from "@/components/ui";
import { formatEur } from "@/lib/format";

export type ReturnStatus = "draft" | "sent" | "credited";
export type ReturnReason = "unused" | "wrong" | "defective" | "other";

export const STATUS_LABEL: Record<ReturnStatus, string> = {
  draft: "Borrador",
  sent: "Enviada, sin abono",
  credited: "Abonada",
};
export const RETURN_STATUSES: ReturnStatus[] = ["draft", "sent", "credited"];

/** The document chip of each state (design R5 C). */
export const STATUS_TONE: Record<ReturnStatus, DocTone> = {
  draft: "draft",
  sent: "pending",
  credited: "done",
};

export const REASON_LABEL: Record<ReturnReason, string> = {
  unused: "No usada",
  wrong: "Equivocada",
  defective: "Defectuosa",
  other: "Otro motivo",
};
export const REASONS = Object.keys(REASON_LABEL) as ReturnReason[];

/** GET /api/supplier-returns (items). Money as decimal strings, before VAT. */
export interface ReturnRow {
  id: string;
  code: string;
  supplierId: string;
  supplier: string;
  status: ReturnStatus;
  note: string | null;
  trackingRef: string | null;
  createdAt: string;
  sentAt: string | null;
  lines: number;
  units: number;
  expected: string;
  creditAmount: string | null;
  creditRef: string | null;
  creditedOn: string | null;
  /** Expected minus credited; positive is money lost. */
  difference: string | null;
  overdue: boolean;
}

export interface ReturnLine {
  id: string;
  inventoryId: string | null;
  sku: string;
  name: string;
  quantity: number;
  unitCost: string;
  reason: ReturnReason;
  fromStock: boolean;
  orderRef: string | null;
  note: string | null;
  /** The part's stock now; null if it was deleted. */
  stock: number | null;
}

/** GET /api/supplier-returns/:id. */
export interface ReturnDetail extends ReturnRow {
  sentBy: string | null;
  createdBy: string | null;
  items: ReturnLine[];
}

export interface ReturnBalance {
  supplierId: string;
  supplier: string;
  pending: string;
  pendingReturns: number;
  overdueReturns: number;
  lost: string;
}

export interface ReturnList {
  items: ReturnRow[];
  balances: ReturnBalance[];
}

/** «2 uds · 45,50 €». */
export const unitsAndValue = (r: Pick<ReturnRow, "units" | "expected">) =>
  `${r.units} ${r.units === 1 ? "ud." : "uds."} · ${formatEur(r.expected)}`;

/** What the credit note left: «Abono completo», «Faltan 7,50 €» or «7,50 € de más». */
export function differenceText(difference: string | null): string | null {
  if (difference === null) return null;
  const d = Math.round(Number(difference) * 100);
  if (d === 0) return "Abono completo";
  return d > 0 ? `Faltan ${formatEur(d / 100)} por abonar` : `${formatEur(-d / 100)} abonados de más`;
}

/** Parts in stock this draft would take more of than there are, by name. */
export function shortLines(lines: ReturnLine[]): string[] {
  const units = new Map<string, { name: string; qty: number; stock: number }>();
  for (const l of lines) {
    if (!l.fromStock || !l.inventoryId) continue;
    const u = units.get(l.inventoryId) ?? { name: l.name, qty: 0, stock: l.stock ?? 0 };
    u.qty += l.quantity;
    units.set(l.inventoryId, u);
  }
  return [...units.values()].filter((u) => u.qty > u.stock).map((u) => `${u.name}: hay ${u.stock}, devuelves ${u.qty}`);
}

/** What to look at in a supplier's balance, or nothing. */
export function balanceWarning(b: ReturnBalance): string | undefined {
  const parts = [
    b.overdueReturns > 0 ? `${b.overdueReturns} sin abono hace más de 30 días` : null,
    Number(b.lost) > 0 ? `Perdido: ${formatEur(b.lost)}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

/** The difference under the credited amount: «faltan 7,50 €», «+2,00 € de más», or nothing when it squares. */
export function differenceShort(difference: string | null): string | null {
  if (difference === null) return null;
  const d = Math.round(Number(difference) * 100);
  if (d === 0) return null;
  return d > 0 ? `faltan ${formatEur(d / 100)}` : `${formatEur(-d / 100)} de más`;
}

/** The table's foot: units, value expected, credited and still missing. */
export function listTotals(rows: ReturnRow[]): { units: number; expected: number; credited: number; missing: number } {
  let units = 0;
  let expected = 0;
  let credited = 0;
  let missing = 0;
  for (const r of rows) {
    units += r.units;
    expected += Math.round(Number(r.expected) * 100);
    credited += Math.round(Number(r.creditAmount ?? 0) * 100);
    if (r.difference !== null) missing += Math.max(0, Math.round(Number(r.difference) * 100));
  }
  return { units, expected: expected / 100, credited: credited / 100, missing: missing / 100 };
}
