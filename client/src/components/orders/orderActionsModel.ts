import type { OrderStatus } from "@/components/ui";

/** Everything the order's action bar can offer. */
export type PanelAction =
  | "finish"
  | "deliver"
  | "charge"
  | "notify"
  | "part"
  | "resume"
  | "refund"
  | "reopen"
  | "warranty"
  | "cancel"
  | "print"
  | "links"
  | "delete";

/**
 * Design R5 B·5.4: each status in the order its actions matter. The first one
 * available is the primary, the next two the secondary buttons, and the rest
 * go under «Más». «links» are the printing and quote links of the menu; on a
 * delivered order «print» (the receipt) is the primary.
 */
const ORDER: Record<OrderStatus, readonly PanelAction[]> = {
  en_progreso: [
    "finish",
    "part",
    "notify",
    "deliver",
    "charge",
    "links",
    "warranty",
    "cancel",
    "delete",
  ],
  pendiente_cliente: [
    "notify",
    "finish",
    "charge",
    "resume",
    "part",
    "deliver",
    "links",
    "warranty",
    "cancel",
    "delete",
  ],
  pendiente_piezas: [
    "part",
    "notify",
    "finish",
    "resume",
    "charge",
    "deliver",
    "links",
    "warranty",
    "cancel",
    "delete",
  ],
  finalizado: [
    "deliver",
    "notify",
    "charge",
    "links",
    "warranty",
    "reopen",
    "cancel",
    "delete",
  ],
  entregado: ["print", "refund", "charge", "links", "reopen", "delete"],
  cancelado: ["refund", "reopen", "links", "delete"],
};

/** Statuses with no primary action: a cancelled order is only looked at. */
const NO_PRIMARY: readonly OrderStatus[] = ["cancelado"];

/** Actions that never take a button on the bar. */
const MENU_ONLY: readonly PanelAction[] = [
  "links",
  "warranty",
  "cancel",
  "delete",
];

export interface PanelBar {
  primary: PanelAction | null;
  secondary: PanelAction[];
  more: PanelAction[];
}

/**
 * One primary, up to two secondary buttons and the rest in «Más», «Eliminar
 * orden…» last. Once every ordered part is in, going back to work leads.
 */
export function panelBar(
  status: OrderStatus,
  available: (a: PanelAction) => boolean,
  { partsIn = false }: { partsIn?: boolean } = {},
): PanelBar {
  const order: readonly PanelAction[] =
    partsIn && status === "pendiente_piezas"
      ? ["resume", ...ORDER[status].filter((a) => a !== "resume")]
      : ORDER[status];
  const actions = order.filter(available);
  const onBar = actions.filter((a) => !MENU_ONLY.includes(a));
  const primary = NO_PRIMARY.includes(status) ? null : (onBar[0] ?? null);
  const secondary = onBar.filter((a) => a !== primary).slice(0, 2);
  const more = actions.filter((a) => a !== primary && !secondary.includes(a));
  return { primary, secondary, more };
}

/** Money taken and not given back: while above 0 the order cannot go to the trash. */
export function netPaid(
  payments: { kind: "charge" | "refund"; amount: string | number }[],
): number {
  const cents = payments.reduce(
    (sum, p) =>
      sum + (p.kind === "refund" ? -1 : 1) * Math.round(Number(p.amount) * 100),
    0,
  );
  return cents / 100;
}
