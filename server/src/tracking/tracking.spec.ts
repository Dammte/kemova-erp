import {
  OrderLocation,
  ServiceStatus,
} from '../service-order/entities/service-order.entity';
import { normaliseCode, trackingStep } from './tracking';

describe('normaliseCode', () => {
  it('reads the code however it is typed', () => {
    expect(normaliseCode('mp-142')).toBe('MP-0142');
    expect(normaliseCode(' MP 0142 ')).toBe('MP-0142');
    expect(normaliseCode('VC0007')).toBe('VC-0007');
    expect(normaliseCode('hola')).toBeNull();
    expect(normaliseCode("MP-1' OR 1=1")).toBeNull();
  });
});

describe('trackingStep', () => {
  it('says a finished repair is ready only once the device is back at the store', () => {
    expect(trackingStep(ServiceStatus.FINALIZADO, null).label).toBe(
      'Lista para recoger',
    );
    expect(
      trackingStep(ServiceStatus.FINALIZADO, OrderLocation.READY_AT_STORE)
        .label,
    ).toBe('Lista para recoger');
    expect(
      trackingStep(ServiceStatus.FINALIZADO, OrderLocation.TO_STORE).label,
    ).toBe('Reparación terminada');
  });

  it('asks the customer to call when the store waits for them', () => {
    expect(trackingStep(ServiceStatus.PENDIENTE_CLIENTE, null).label).toBe(
      'Esperando tu respuesta',
    );
    expect(
      trackingStep(ServiceStatus.EN_PROGRESO, OrderLocation.AT_WORKSHOP).detail,
    ).toBe('Tu equipo está en nuestro taller.');
  });
});
