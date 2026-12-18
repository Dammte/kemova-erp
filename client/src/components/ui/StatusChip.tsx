import { CircleCheck, CircleX, ChevronDown, Hourglass, Package, PackageCheck, Wrench, type LucideIcon } from "lucide-react";
import styles from "./StatusChip.module.css";

/** The six order statuses of the server. */
export type OrderStatus =
  | "en_progreso"
  | "pendiente_cliente"
  | "pendiente_piezas"
  | "finalizado"
  | "entregado"
  | "cancelado";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  en_progreso: "En progreso",
  pendiente_cliente: "Pendiente cliente",
  pendiente_piezas: "Pendiente de piezas",
  finalizado: "Finalizado",
  entregado: "Entregado",
  cancelado: "Cancelado",
};

/** The icon of each status, to pair with its colour and name (Daniel, 2026-12-18). */
export const STATUS_ICON: Record<OrderStatus, LucideIcon> = {
  en_progreso: Wrench,
  pendiente_cliente: Hourglass,
  pendiente_piezas: Package,
  finalizado: CircleCheck,
  entregado: PackageCheck,
  cancelado: CircleX,
};

/**
 * Design R4 (a): a soft pill with a dot of the status colour and its name.
 * The name is always shown, so the colour is never the only cue. With
 * `editable` it carries a small arrow: it is the trigger of the status menu.
 */
export function StatusChip({ status, editable = false }: { status: OrderStatus; editable?: boolean }) {
  return (
    <span className={`${styles.chip} ${styles[status]}`}>
      <span className={styles.dot} aria-hidden />
      {STATUS_LABEL[status]}
      {editable && <ChevronDown size={14} aria-hidden className={styles.arrow} />}
    </span>
  );
}
