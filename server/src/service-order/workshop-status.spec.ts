import {
  OrderLocation,
  OrderResult,
  ServiceStatus,
  WorkshopStatus,
} from './entities/service-order.entity';
import {
  handoverMove,
  workshopOnMove,
  workshopOnStatus,
  workshopStatusProblem,
} from './workshop-status';

describe('workshop status', () => {
  it('follows the shipments: received at the workshop, returned when sent back', () => {
    expect(workshopOnMove(OrderLocation.AT_WORKSHOP)).toEqual({
      workshopStatus: WorkshopStatus.RECEIVED,
    });
    expect(workshopOnMove(OrderLocation.TO_STORE)).toEqual({
      workshopStatus: WorkshopStatus.RETURNED,
    });
    expect(workshopOnMove(OrderLocation.TO_WORKSHOP)).toEqual({});
    expect(workshopOnMove(OrderLocation.READY_AT_STORE)).toEqual({});
  });

  it('follows the order status only while the workshop has the device', () => {
    const at = OrderLocation.AT_WORKSHOP;
    expect(workshopOnStatus(at, ServiceStatus.EN_PROGRESO, null)).toBe(
      WorkshopStatus.REPAIRING,
    );
    expect(workshopOnStatus(at, ServiceStatus.PENDIENTE_PIEZAS, null)).toBe(
      WorkshopStatus.WAITING_PART,
    );
    expect(
      workshopOnStatus(at, ServiceStatus.FINALIZADO, OrderResult.NOT_REPAIRED),
    ).toBe(WorkshopStatus.NOT_REPAIRED);
    expect(
      workshopOnStatus(at, ServiceStatus.FINALIZADO, OrderResult.REPAIRED),
    ).toBe(WorkshopStatus.REPAIRED);
    // Delivering to the client is the store's, not the workshop's.
    expect(workshopOnStatus(at, ServiceStatus.ENTREGADO, null)).toBeUndefined();
    expect(
      workshopOnStatus(
        OrderLocation.READY_AT_STORE,
        ServiceStatus.FINALIZADO,
        null,
      ),
    ).toBeUndefined();
    expect(
      workshopOnStatus(null, ServiceStatus.FINALIZADO, null),
    ).toBeUndefined();
  });

  it('is set by hand only once the device reached the workshop', () => {
    expect(workshopStatusProblem(null)).toMatch(/un solo estado/);
    expect(workshopStatusProblem(OrderLocation.AT_STORE)).toMatch(
      /no ha llegado/,
    );
    expect(workshopStatusProblem(OrderLocation.TO_WORKSHOP)).toMatch(
      /no ha llegado/,
    );
    expect(workshopStatusProblem(OrderLocation.AT_WORKSHOP)).toBeNull();
    expect(workshopStatusProblem(OrderLocation.READY_AT_STORE)).toBeNull();
  });

  it("hands a nearby store's device over at the counter, only from where it is", () => {
    const open = ServiceStatus.EN_PROGRESO;
    expect(handoverMove(OrderLocation.AT_STORE, open, 'workshop')).toEqual({
      location: OrderLocation.AT_WORKSHOP,
    });
    expect(handoverMove(OrderLocation.AT_WORKSHOP, open, 'store')).toEqual({
      location: OrderLocation.READY_AT_STORE,
    });
    for (const [where, to] of [
      [OrderLocation.AT_WORKSHOP, 'workshop'],
      [OrderLocation.TO_WORKSHOP, 'workshop'],
      [OrderLocation.READY_AT_STORE, 'workshop'],
      [OrderLocation.AT_STORE, 'store'],
      [OrderLocation.TO_STORE, 'store'],
      [null, 'workshop'],
    ] as const) {
      expect(handoverMove(where, open, to)).toHaveProperty('problem');
    }
    expect(
      handoverMove(OrderLocation.AT_STORE, ServiceStatus.CANCELADO, 'workshop'),
    ).toHaveProperty('problem');
    expect(
      handoverMove(OrderLocation.AT_WORKSHOP, ServiceStatus.ENTREGADO, 'store'),
    ).toHaveProperty('problem');
  });
});
