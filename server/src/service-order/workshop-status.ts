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
