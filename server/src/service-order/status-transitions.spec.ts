import { UserRole } from '../users/entities/user.entity';
import {
  OrderLocation as L,
  ServiceStatus as S,
} from './entities/service-order.entity';
import {
  finishProblem,
  storeStatusProblem,
  transitionProblem,
} from './status-transitions';

const SUPER = UserRole.SUPER_ADMIN;
const STORE = UserRole.STORE_ADMIN;

describe('transitionProblem', () => {
  it('moves freely between the open statuses', () => {
    const open = [S.EN_PROGRESO, S.PENDIENTE_CLIENTE, S.PENDIENTE_PIEZAS];
    for (const from of open)
      for (const to of [...open, S.FINALIZADO, S.CANCELADO])
        expect(transitionProblem(from, to)).toBeNull();
  });

  it('delivers a finished order, or straight from the workshop', () => {
    expect(transitionProblem(S.FINALIZADO, S.ENTREGADO)).toBeNull();
    expect(transitionProblem(S.EN_PROGRESO, S.ENTREGADO)).toBeNull();
    expect(transitionProblem(S.CANCELADO, S.ENTREGADO)).toMatch(/cancelada/);
  });

  it('lets a finished order go back to work', () => {
    expect(transitionProblem(S.FINALIZADO, S.EN_PROGRESO)).toBeNull();
  });

  it('reopens a delivered or cancelled order, whoever asks', () => {
    expect(transitionProblem(S.CANCELADO, S.EN_PROGRESO)).toBeNull();
    expect(transitionProblem(S.ENTREGADO, S.EN_PROGRESO)).toBeNull();
    expect(transitionProblem(S.ENTREGADO, S.FINALIZADO)).toBeNull();
  });

  it('keeping the same status is never a problem', () => {
    expect(transitionProblem(S.ENTREGADO, S.ENTREGADO)).toBeNull();
  });
});

describe('finishProblem', () => {
  it('a store finishes only while it has the device', () => {
    for (const away of [L.TO_WORKSHOP, L.AT_WORKSHOP, L.TO_STORE])
      expect(finishProblem(away, STORE)).toMatch(/la finaliza el taller/);
    for (const here of [L.AT_STORE, L.READY_AT_STORE, null])
      expect(finishProblem(here, STORE)).toBeNull();
  });

  it('the workshop finishes wherever the device is', () => {
    expect(finishProblem(L.AT_WORKSHOP, SUPER)).toBeNull();
    expect(finishProblem(L.TO_STORE, SUPER)).toBeNull();
  });
});

describe('storeStatusProblem (Daniel, 2026-12-10)', () => {
  it('lets a partner store set back to work, cancel and deliver', () => {
    expect(storeStatusProblem(S.PENDIENTE_CLIENTE, S.EN_PROGRESO)).toBeNull();
    expect(storeStatusProblem(S.EN_PROGRESO, S.CANCELADO)).toBeNull();
    expect(storeStatusProblem(S.FINALIZADO, S.ENTREGADO)).toBeNull();
  });

  it('lets a store undo a delivery, back to finished only', () => {
    expect(storeStatusProblem(S.ENTREGADO, S.FINALIZADO)).toBeNull();
    expect(storeStatusProblem(S.EN_PROGRESO, S.FINALIZADO)).toMatch(
      /lo pone el taller/,
    );
  });

  it('does not let a store reopen what was finished or delivered', () => {
    for (const from of [S.FINALIZADO, S.ENTREGADO])
      expect(storeStatusProblem(from, S.EN_PROGRESO)).toMatch(
        /reabre el taller/,
      );
    expect(storeStatusProblem(S.CANCELADO, S.EN_PROGRESO)).toBeNull();
  });

  it('cancels only an unfinished order that is in the store', () => {
    expect(
      storeStatusProblem(S.EN_PROGRESO, S.CANCELADO, L.AT_STORE),
    ).toBeNull();
    expect(
      storeStatusProblem(S.EN_PROGRESO, S.CANCELADO, L.READY_AT_STORE),
    ).toBeNull();
    for (const away of [L.TO_WORKSHOP, L.AT_WORKSHOP, L.TO_STORE])
      expect(storeStatusProblem(S.EN_PROGRESO, S.CANCELADO, away)).toMatch(
        /la cancela el taller/,
      );
    expect(storeStatusProblem(S.FINALIZADO, S.CANCELADO, L.AT_STORE)).toMatch(
      /cancela el taller/,
    );
  });

  it("leaves the workshop's statuses to the workshop", () => {
    for (const to of [S.PENDIENTE_CLIENTE, S.PENDIENTE_PIEZAS, S.FINALIZADO]) {
      expect(storeStatusProblem(S.EN_PROGRESO, to)).toMatch(
        /lo pone el taller/,
      );
    }
  });

  it('delivers only what the workshop finished', () => {
    expect(storeStatusProblem(S.EN_PROGRESO, S.ENTREGADO)).toMatch(
      /el taller la ha finalizado/,
    );
  });
});
