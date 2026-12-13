import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/**
 * Daniel, 2026-12-12 (audit): a store does not reopen what the workshop
 * finished or it delivered, cancels only an unfinished order it still holds,
 * and a cancelled order left at the workshop can go back to its store.
 */
describe('Store reopening and cancelling', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let clientId: string;

  const call = (m: 'post' | 'patch', c: string, u: string, b: object = {}) =>
    t.http()[m](u).set('Cookie', c).set('Origin', ORIGIN).send(b);
  const order = async () =>
    (
      await call('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: 100,
      })
    ).body as { id: string; code: string };
  const row = async (id: string) =>
    (
      await t.db.query(
        `SELECT status, location, "finishedAt", "commissionAmount" FROM service_orders WHERE id=$1`,
        [id],
      )
    )[0];
  const toWorkshop = async (o: { id: string; code: string }) => {
    const s = (await call('post', vc, '/api/shipments', { orderIds: [o.id] }))
      .body.id;
    await call('post', sa, `/api/shipments/${s}/scan`, { code: o.code });
  };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    const store = (
      await call('post', sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
        commissionType: 'fixed',
        commissionValue: 20,
      })
    ).body;
    await call('post', sa, '/api/users', {
      username: 'villarcayo',
      fullName: 'Tienda Villarcayo',
      email: 'vc@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: store.id,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = 'vc@kenova.test'`,
    );
    vc = await t.login('vc@kenova.test');
    clientId = (await call('post', vc, '/api/clients', { firstName: 'Iker' }))
      .body.id;
  });
  afterAll(() => t.close());

  it('the store cannot reopen a finished or delivered order; the workshop can', async () => {
    const o = await order();
    await call('patch', sa, `/api/service-orders/${o.id}`, {
      status: 'finalizado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    const res = await call('patch', vc, `/api/service-orders/${o.id}`, {
      status: 'en_progreso',
    });
    expect(res.status).toBe(403);
    await call('patch', vc, `/api/service-orders/${o.id}`, {
      status: 'entregado',
    });
    expect(
      (
        await call('patch', vc, `/api/service-orders/${o.id}`, {
          status: 'en_progreso',
        })
      ).status,
    ).toBe(403);
    const kept = await row(o.id);
    expect(kept.status).toBe('entregado');
    expect(kept.commissionAmount).toBe('20.00');
    expect(
      (
        await call('patch', sa, `/api/service-orders/${o.id}`, {
          status: 'en_progreso',
        })
      ).status,
    ).toBe(200);
  });

  it('the store cancels in the store, not while the device is away or once finished', async () => {
    const away = await order();
    await toWorkshop(away);
    const denied = await call('patch', vc, `/api/service-orders/${away.id}`, {
      status: 'cancelado',
    });
    expect(denied.status).toBe(403);
    expect((await row(away.id)).status).toBe('en_progreso');

    const finished = await order();
    await call('patch', sa, `/api/service-orders/${finished.id}`, {
      status: 'finalizado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    expect(
      (
        await call('patch', vc, `/api/service-orders/${finished.id}`, {
          status: 'cancelado',
        })
      ).status,
    ).toBe(403);

    const here = await order();
    expect(
      (
        await call('patch', vc, `/api/service-orders/${here.id}`, {
          status: 'cancelado',
          cancelReason: 'No quiere',
        })
      ).status,
    ).toBe(200);
  });

  it('a cancelled order left at the workshop goes back to its store', async () => {
    const o = await order();
    await toWorkshop(o);
    expect(
      (
        await call('patch', sa, `/api/service-orders/${o.id}`, {
          status: 'cancelado',
          cancelReason: 'Cliente desiste',
        })
      ).status,
    ).toBe(200);
    const back = await call(
      'post',
      sa,
      `/api/service-orders/${o.id}/handover`,
      { to: 'store' },
    );
    expect(back.status).toBe(200);
    expect((await row(o.id)).location).toBe('ready_at_store');

    const second = await order();
    await toWorkshop(second);
    await call('patch', sa, `/api/service-orders/${second.id}`, {
      status: 'cancelado',
      cancelReason: 'x',
    });
    const ship = await call('post', sa, '/api/shipments', {
      orderIds: [second.id],
      toStoreId: (
        await t.db.query(`SELECT id FROM stores WHERE prefix='VC'`)
      )[0].id,
    });
    expect(ship.status).toBe(201);
    // but a cancelled order in the store is not sent to the workshop
    const mine = await order();
    await call('patch', vc, `/api/service-orders/${mine.id}`, {
      status: 'cancelado',
      cancelReason: 'x',
    });
    expect(
      (await call('post', vc, '/api/shipments', { orderIds: [mine.id] }))
        .status,
    ).toBe(400);
  });
});

describe('Undoing a delivery', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;

  const call = (m: 'post' | 'patch', c: string, u: string, b: object = {}) =>
    t.http()[m](u).set('Cookie', c).set('Origin', ORIGIN).send(b);

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    const store = (
      await call('post', sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
        commissionType: 'fixed',
        commissionValue: 20,
      })
    ).body;
    await call('post', sa, '/api/users', {
      username: 'villarcayo',
      fullName: 'Tienda Villarcayo',
      email: 'vc@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: store.id,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = 'vc@kenova.test'`,
    );
    vc = await t.login('vc@kenova.test');
  });
  afterAll(() => t.close());

  it('lets the store go back from delivered to finished, keeping the finish and the commission', async () => {
    const clientId = (
      await call('post', vc, '/api/clients', { firstName: 'Iker' })
    ).body.id;
    const o = (
      await call('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: 100,
      })
    ).body;
    await call('patch', sa, `/api/service-orders/${o.id}`, {
      status: 'finalizado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    await call('patch', vc, `/api/service-orders/${o.id}`, {
      status: 'entregado',
    });
    const res = await call('patch', vc, `/api/service-orders/${o.id}`, {
      status: 'finalizado',
    });
    expect(res.status).toBe(200);
    const row = (
      await t.db.query(
        `SELECT status, "finishedAt", "deliveredAt", "commissionAmount" FROM service_orders WHERE id=$1`,
        [o.id],
      )
    )[0];
    expect(row.status).toBe('finalizado');
    expect(row.finishedAt).not.toBeNull();
    expect(row.deliveredAt).toBeNull();
    expect(row.commissionAmount).toBe('20.00');
    // Still not a way to finish what the workshop has not.
    const open = (
      await call('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: 10,
      })
    ).body;
    expect(
      (
        await call('patch', vc, `/api/service-orders/${open.id}`, {
          status: 'finalizado',
        })
      ).status,
    ).toBe(403);
  });
});
