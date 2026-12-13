import { UserRole } from '../users/entities/user.entity';
import {
  LOCATION_LABEL,
  OrderLocation,
  ServiceStatus,
} from './entities/service-order.entity';

const CLOSED: ServiceStatus[] = [
  ServiceStatus.ENTREGADO,
  ServiceStatus.CANCELADO,
];

/**
 * Why an order cannot move from `from` to `to` through the API, or null when
 * it can (design R3 B3). The screens only offer the allowed moves; this keeps
 * a stale screen or a hand-made request from skipping steps.
 */
export function transitionProblem(
  from: ServiceStatus,
  to: ServiceStatus,
): string | null {
  if (from === to) return null;
  // Delivering straight from the workshop stays possible (it sets both
  // dates): the screens offer «Entregar» only once finished.
  // Daniel, 2026-12-01: a store reopens its own delivered or cancelled
  // orders too (each account only reaches its own, see store-scope).
  // A cancelled order is reopened back to work, never delivered as it is.
  if (from === ServiceStatus.CANCELADO && to === ServiceStatus.ENTREGADO)
    return 'La orden está cancelada: reábrela antes de entregarla';
  return null;
}

/**
 * Why a move cannot be done in a batch (design R3 B4: only the moves the
 * list makes on the spot), or null. A finished order only goes back to work;
 * a delivered or cancelled one is reopened from its own page, with a reason.
 */
export function bulkProblem(
  from: ServiceStatus,
  to: ServiceStatus,
): string | null {
  if (CLOSED.includes(from))
    return from === ServiceStatus.ENTREGADO
      ? 'Está entregada: se reabre desde su ficha'
      : 'Está cancelada: se reabre desde su ficha';
  if (from === ServiceStatus.FINALIZADO && to !== ServiceStatus.EN_PROGRESO)
    return 'Está finalizada: solo puede volver a «En progreso»';
  return null;
}

/**
 * The statuses a partner store sets by hand (Daniel, 2026-12-10): back to
 * work («En progreso», which is also where an order starts), cancelled, or
 * delivered once the workshop has finished it. The rest are the workshop's.
 */
const STORE_STATUSES: ServiceStatus[] = [
  ServiceStatus.EN_PROGRESO,
  ServiceStatus.CANCELADO,
  ServiceStatus.ENTREGADO,
];

/** Why a partner store cannot set `to` by hand on an order at `from`, or null. */
export function storeStatusProblem(
  from: ServiceStatus,
  to: ServiceStatus,
  location?: OrderLocation | null,
): string | null {
  if (from === to) return null;
  // Daniel, 2026-12-12: a delivery pressed by mistake is undone by the store
  // (back to «Finalizado»); the finish date and the commission stay.
  if (to === ServiceStatus.FINALIZADO && from === ServiceStatus.ENTREGADO)
    return null;
  if (!STORE_STATUSES.includes(to))
    return 'Ese estado lo pone el taller: la tienda pasa sus órdenes a En progreso, Cancelado o Entregado';
  if (to === ServiceStatus.ENTREGADO && from !== ServiceStatus.FINALIZADO)
    return 'Se entrega cuando el taller la ha finalizado';
  // Daniel, 2026-12-12: what the workshop finished or the store delivered is
  // not undone by the store (it would drop the order from the invoice): a
  // customer who comes back is a warranty order; the workshop reopens.
  if (
    to === ServiceStatus.EN_PROGRESO &&
    (from === ServiceStatus.FINALIZADO || from === ServiceStatus.ENTREGADO)
  )
    return 'Una orden finalizada o entregada la reabre el taller: si el cliente vuelve, abre una orden de garantía';
  // Daniel, 2026-12-12: a store cancels only what it still holds and the
  // workshop has not finished; otherwise the workshop decides what is billed.
  if (to === ServiceStatus.CANCELADO) {
    if (from === ServiceStatus.FINALIZADO || from === ServiceStatus.ENTREGADO)
      return 'Una orden finalizada o entregada la cancela el taller';
    if (location && AWAY.includes(location))
      return `El equipo no está en la tienda (${LOCATION_LABEL[location]}): la cancela el taller`;
  }
  return null;
}

/** Where a store's device is out of the store's hands: on its way or at the workshop. */
const AWAY: OrderLocation[] = [
  OrderLocation.TO_WORKSHOP,
  OrderLocation.AT_WORKSHOP,
  OrderLocation.TO_STORE,
];

/**
 * Why `role` cannot finish an order whose device is at `location`, or null.
 * Whoever has the device finishes it: a store waits while it is away, and the
 * workshop's own orders (no location) are not affected.
 */
export function finishProblem(
  location: OrderLocation | null | undefined,
  role: UserRole,
): string | null {
  if (role === UserRole.SUPER_ADMIN || !location || !AWAY.includes(location))
    return null;
  return `El equipo no está en la tienda (${LOCATION_LABEL[location]}): la finaliza el taller`;
}
