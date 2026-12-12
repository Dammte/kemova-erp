import {
  OrderLocation,
  OrderResult,
  ServiceStatus,
  WorkshopStatus,
} from './entities/service-order.entity';

/** Where the workshop has, or has had, a partner store's device. */
const THROUGH_WORKSHOP: OrderLocation[] = [
  OrderLocation.AT_WORKSHOP,
  OrderLocation.TO_STORE,
  OrderLocation.READY_AT_STORE,
];

/**
 * What a shipment does to the workshop's status: receiving the device at the
 * workshop starts it, sending it back closes it.
 */
export function workshopOnMove(to: OrderLocation): {
  workshopStatus?: WorkshopStatus;
} {
  if (to === OrderLocation.AT_WORKSHOP)
    return { workshopStatus: WorkshopStatus.RECEIVED };
  if (to === OrderLocation.TO_STORE)
    return { workshopStatus: WorkshopStatus.RETURNED };
  return {};
}

/**
 * The workshop's status that follows from the workshop moving the order
 * status while it has the device, so the workshop does not write it twice;
 * undefined when it does not change.
 */
export function workshopOnStatus(
  location: OrderLocation | null | undefined,
  status: ServiceStatus,
  result: OrderResult | null | undefined,
): WorkshopStatus | undefined {
  if (location !== OrderLocation.AT_WORKSHOP) return undefined;
  switch (status) {
    case ServiceStatus.EN_PROGRESO:
      return WorkshopStatus.REPAIRING;
    case ServiceStatus.PENDIENTE_PIEZAS:
      return WorkshopStatus.WAITING_PART;
    case ServiceStatus.FINALIZADO:
      return result === OrderResult.NOT_REPAIRED
        ? WorkshopStatus.NOT_REPAIRED
        : WorkshopStatus.REPAIRED;
    default:
      return undefined;
  }
}

/** Why the workshop cannot set its status on the order, or null. */
export function workshopStatusProblem(
  location: OrderLocation | null | undefined,
): string | null {
  if (!location) return 'Es una orden del taller: tiene un solo estado.';
  if (!THROUGH_WORKSHOP.includes(location))
    return 'El equipo aún no ha llegado al taller.';
  return null;
}

/** Where a device goes when it changes hands without a shipment. */
export type Handover = 'workshop' | 'store';

/**
 * A partner store near the workshop brings its devices by hand, one by one:
 * the workshop marks them received and, once done, handed back. Returns the new
 * location, or why it cannot be done.
 */
export function handoverMove(
  location: OrderLocation | null | undefined,
  status: ServiceStatus,
  to: Handover,
): { location: OrderLocation } | { problem: string } {
  if (!location) return { problem: 'Es una orden del taller: no viaja.' };
  // A cancelled order still at the workshop can go back to its store.
  const closed =
    status === ServiceStatus.ENTREGADO ||
    (status === ServiceStatus.CANCELADO && to === 'workshop');
  if (closed) return { problem: 'La orden ya está cerrada.' };
  if (to === 'workshop') {
    if (location === OrderLocation.AT_STORE)
      return { location: OrderLocation.AT_WORKSHOP };
    if (location === OrderLocation.TO_WORKSHOP)
      return { problem: 'Viene en un envío: recíbelo desde Envíos.' };
    return {
      problem: 'El equipo ya está en el taller o ha vuelto a la tienda.',
    };
  }
  if (location === OrderLocation.AT_WORKSHOP)
    return { location: OrderLocation.READY_AT_STORE };
  if (location === OrderLocation.TO_STORE)
    return { problem: 'Va en un envío: la tienda lo recibe desde Envíos.' };
  return { problem: 'El equipo no está en el taller.' };
}
