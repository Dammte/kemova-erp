import {
  OrderLocation,
  ServiceStatus,
} from '../service-order/entities/service-order.entity';

/** What «Localiza mi reparación» tells the customer, in their words. */
export interface TrackingStep {
  label: string;
  detail: string;
}

/**
 * The order status and, for a partner store's order, where the device is,
 * said for the customer. The workshop's internal status is never shown.
 */
export function trackingStep(
  status: ServiceStatus,
  location: OrderLocation | null | undefined,
): TrackingStep {
  switch (status) {
    case ServiceStatus.ENTREGADO:
      return { label: 'Entregada', detail: 'Ya recogiste tu equipo.' };
    case ServiceStatus.CANCELADO:
      return {
        label: 'Cancelada',
        detail:
          'Esta reparación se canceló. Si tienes dudas, llama a la tienda.',
      };
    case ServiceStatus.FINALIZADO:
      if (
        location === OrderLocation.AT_WORKSHOP ||
        location === OrderLocation.TO_STORE
      ) {
        return {
          label: 'Reparación terminada',
          detail:
            'Tu equipo vuelve a la tienda. Te avisaremos cuando puedas recogerlo.',
        };
      }
      return {
        label: 'Lista para recoger',
        detail: 'Puedes pasar a recoger tu equipo en horario de tienda.',
      };
    case ServiceStatus.PENDIENTE_CLIENTE:
      return {
        label: 'Esperando tu respuesta',
        detail:
          'Necesitamos que nos confirmes algo. Llama a la tienda, por favor.',
      };
    case ServiceStatus.PENDIENTE_PIEZAS:
      return {
        label: 'Esperando una pieza',
        detail: 'Hemos pedido la pieza; seguimos en cuanto llegue.',
      };
    default:
      return location === OrderLocation.TO_WORKSHOP ||
        location === OrderLocation.AT_WORKSHOP
        ? {
            label: 'En reparación',
            detail: 'Tu equipo está en nuestro taller.',
          }
        : {
            label: 'En reparación',
            detail: 'Estamos trabajando en tu equipo.',
          };
  }
}

/** «mp-142», « MP-0142 » → «MP-0142»; null if it is not an order code. */
export function normaliseCode(raw: string): string | null {
  const m = /^\s*([a-z]{1,6})\s*-?\s*(\d{1,7})\s*$/i.exec(raw);
  if (!m) return null;
  return `${m[1].toUpperCase()}-${m[2].padStart(4, '0')}`;
}

/** Digits compared: a Spanish number has 9, whatever prefix comes before. */
export const PHONE_DIGITS = 9;

/**
 * «611 22 33 44», «+34 611223344», «0034-611-22-33-44» → «611223344»: the
 * last 9 digits, so the prefix and the spacing never matter. Null when the
 * phone is too short to be a whole number.
 */
export function normalisePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < PHONE_DIGITS || digits.length > 15) return null;
  return digits.slice(-PHONE_DIGITS);
}
