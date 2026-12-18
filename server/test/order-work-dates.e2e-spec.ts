import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/**
 * Daniel, 2026-12-18: the finish and delivery dates default to the moment of
 * the click and can be corrected when they were recorded late.
 */
describe('Order finish and delivery dates', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let clientId: string;

  const send = (cookie: string, url: string, body: object = {}) =>
    t.http().post(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
  const patch = (cookie: string, url: string, body: object) =>
    t.http().patch(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
  const dates = (cookie: string, id: string, body: object) =>
    patch(cookie, `/api/service-orders/${id}/work-dates`, body);
  const ago = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString();
  const finish = (cookie: string, id: string) =>
    patch(cookie, `/api/service-orders/${id}`, {
      status: 'finalizado',
      result: 'repaired',
      workDone: 'Reparada',
    });

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    const store = (
      await send(sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
      })
    ).body as { id: string };
    await send(sa, '/api/users', {
      username: 'tiendavc',
      fullName: 'Tienda Villarcayo',
      email: 'vc@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: store.id,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = 'vc@kenova.test'`,
    );
    vc = await t.login('vc@kenova.test');
    clientId = (
      (await send(sa, '/api/clients', { firstName: 'Sonia' })).body as {
        id: string;
      }
    ).id;
  });
  afterAll(() => t.close());

  it('moves the finish and the delivery dates, with a trace', async () => {
    const o = (await send(sa, '/api/service-orders', { clientId })).body as {
      id: string;
    };
    await t.db.query(
      `UPDATE service_orders SET "createdAt" = now() - interval '10 days' WHERE id = $1`,
      [o.id],
    );
    // Not finished yet: nothing to move.
    expect((await dates(sa, o.id, { finishedAt: ago(3) })).status).toBe(400);
    expect((await finish(sa, o.id)).status).toBe(200);
    const moved = await dates(sa, o.id, { finishedAt: ago(3) });
    expect(moved.status).toBe(200);
    expect(new Date(moved.body.finishedAt).getTime()).toBeLessThan(
      Date.now() - 2.9 * 86_400_000,
    );
    // Not delivered yet.
    expect((await dates(sa, o.id, { deliveredAt: ago(1) })).status).toBe(400);
    expect(
      (await patch(sa, `/api/service-orders/${o.id}`, { status: 'entregado' }))
        .status,
    ).toBe(200);
    expect((await dates(sa, o.id, { deliveredAt: ago(1) })).status).toBe(200);
    const [h]: { description: string }[] = await t.db.query(
      `SELECT description FROM service_history
        WHERE "serviceOrderId" = $1 AND action = 'fechas_trabajo'
        ORDER BY "createdAt" LIMIT 1`,
      [o.id],
    );
    expect(h.description).toMatch(/^Fechas corregidas\. Fin: .+ → .+$/);

    // Delivery never before the finish, nothing in the future or before it came in.
    expect((await dates(sa, o.id, { deliveredAt: ago(5) })).status).toBe(400);
    expect((await dates(sa, o.id, { finishedAt: ago(-2) })).status).toBe(400);
    expect((await dates(sa, o.id, { finishedAt: ago(12) })).status).toBe(400);
    expect((await dates(sa, o.id, {})).status).toBe(400);
    expect((await dates(sa, o.id, { finishedAt: 'ayer' })).status).toBe(400);
  });

  it("a partner store moves its delivery date but not the workshop's finish date", async () => {
    const o = (await send(vc, '/api/service-orders', { clientId })).body as {
      id: string;
    };
    expect((await finish(sa, o.id)).status).toBe(200);
    await t.db.query(
      `UPDATE service_orders SET location = 'at_store' WHERE id = $1`,
      [o.id],
    );
    expect(
      (await patch(vc, `/api/service-orders/${o.id}`, { status: 'entregado' }))
        .status,
    ).toBe(200);
    await t.db.query(
      `UPDATE service_orders SET "createdAt" = now() - interval '10 days', "finishedAt" = now() - interval '3 days' WHERE id = $1`,
      [o.id],
    );
    expect((await dates(vc, o.id, { finishedAt: ago(1) })).status).toBe(403);
    const last = await dates(vc, o.id, { deliveredAt: ago(1) });
    expect(last.status).toBe(200);
  });
});
