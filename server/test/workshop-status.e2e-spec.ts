import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/**
 * Daniel, 2026-12-02: the workshop keeps its own status of a partner store's
 * order, apart from the order status, which stays the store's.
 */
describe("The workshop's own status of a partner store's order", () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let vcStoreId: string;
  let clientId: string;

  const send = (cookie: string, url: string, body: object = {}) =>
    t.http().post(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
  const patch = (cookie: string, url: string, body: object) =>
    t.http().patch(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
  const get = (cookie: string, url: string) =>
    t.http().get(url).set('Cookie', cookie);
  const order = async (id: string) =>
    (await get(sa, `/api/service-orders/${id}`)).body as {
      status: string;
      location: string | null;
      workshopStatus: string | null;
    };
  const ship = async (orderIds: string[], cookie = vc, body: object = {}) =>
    (await send(cookie, '/api/shipments', { orderIds, ...body })).body as {
      id: string;
    };
  const scan = (shipmentId: string, code: string, cookie = sa) =>
    send(cookie, `/api/shipments/${shipmentId}/scan`, { code });
  const setWorkshop = (id: string, status: string, cookie = sa) =>
    patch(cookie, `/api/service-orders/${id}/workshop-status`, { status });
  const workshopList = async () =>
    (
      (await get(sa, '/api/service-orders/list?view=workshop')).body as {
        rows: { id: string; workshopStatus: string | null }[];
      }
    ).rows.map((r) => r.id);

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    const store = (
      await send(sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
      })
    ).body;
    vcStoreId = store.id;
    await send(sa, '/api/users', {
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
    clientId = (await send(vc, '/api/clients', { firstName: 'Sonia' })).body.id;
  });
  afterAll(() => t.close());

  it('follows the device: received at the workshop, moved by its work, returned when sent back', async () => {
    const o = (await send(vc, '/api/service-orders', { clientId })).body as {
      id: string;
      code: string;
    };
    // Still at the store: nothing for the workshop yet.
    expect((await order(o.id)).workshopStatus).toBeNull();
    expect((await setWorkshop(o.id, 'repairing')).status).toBe(400);
    expect(await workshopList()).not.toContain(o.id);

    const out = await ship([o.id]);
    await scan(out.id, o.code);
    expect(await order(o.id)).toMatchObject({
      location: 'at_workshop',
      workshopStatus: 'received',
    });
    expect(await workshopList()).toContain(o.id);

    // The workshop's work moves its status along.
    await patch(sa, `/api/service-orders/${o.id}`, {
      status: 'pendiente_piezas',
    });
    expect((await order(o.id)).workshopStatus).toBe('waiting_part');
    await patch(sa, `/api/service-orders/${o.id}`, {
      status: 'finalizado',
      workDone: 'Cambiado el conector de carga',
      result: 'repaired',
    });
    expect((await order(o.id)).workshopStatus).toBe('repaired');

    // Sent back: out of the workshop's list, while the store still has to
    // hand it over to its client.
    const back = await ship([o.id], sa, { toStoreId: vcStoreId });
    expect(await order(o.id)).toMatchObject({
      status: 'finalizado',
      location: 'to_store',
      workshopStatus: 'returned',
    });
    expect(await workshopList()).not.toContain(o.id);
    await scan(back.id, o.code, vc);
    expect(
      (await patch(vc, `/api/service-orders/${o.id}`, { status: 'entregado' }))
        .status,
    ).toBe(200);
    expect(await order(o.id)).toMatchObject({
      status: 'entregado',
      workshopStatus: 'returned',
    });
  });

  it('is set by hand by the workshop only, with a trace, and leaves the store status alone', async () => {
    const o = (await send(vc, '/api/service-orders', { clientId })).body as {
      id: string;
      code: string;
    };
    const out = await ship([o.id]);
    await scan(out.id, o.code);

    expect((await setWorkshop(o.id, 'repairing', vc)).status).toBe(403);
    expect((await setWorkshop(o.id, 'nope')).status).toBe(400);
    const res = await setWorkshop(o.id, 'returned');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'en_progreso',
      workshopStatus: 'returned',
    });
    expect(await workshopList()).not.toContain(o.id);
    const [h] = await t.db.query(
      `SELECT description FROM service_history
        WHERE "serviceOrderId" = $1 AND action = 'estado_taller'`,
      [o.id],
    );
    expect(h.description).toBe('Taller: «Devuelto a la tienda»');
    // The store sees it, read only.
    expect(
      (await get(vc, `/api/service-orders/${o.id}`)).body.workshopStatus,
    ).toBe('returned');
  });

  it("the workshop's own orders keep a single status and stay in its list", async () => {
    const own = (await send(sa, '/api/service-orders', { clientId })).body as {
      id: string;
    };
    expect((await order(own.id)).workshopStatus).toBeNull();
    expect((await setWorkshop(own.id, 'repairing')).status).toBe(400);
    expect(await workshopList()).toContain(own.id);
  });

  it("hand delivery: the workshop receives and hands back a nearby store's device without a shipment", async () => {
    const o = (await send(vc, '/api/service-orders', { clientId })).body as {
      id: string;
    };
    const handover = (to: string, cookie = sa) =>
      send(cookie, `/api/service-orders/${o.id}/handover`, { to });

    expect((await handover('workshop', vc)).status).toBe(403);
    expect((await handover('elsewhere')).status).toBe(400);
    expect((await handover('store')).status).toBe(400);

    const got = await handover('workshop');
    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({
      location: 'at_workshop',
      workshopStatus: 'received',
    });
    expect(await workshopList()).toContain(o.id);
    expect((await handover('workshop')).status).toBe(400);

    await patch(sa, `/api/service-orders/${o.id}`, {
      status: 'finalizado',
      workDone: 'Cambiada la batería',
      result: 'repaired',
    });
    expect((await handover('store')).body).toMatchObject({
      location: 'ready_at_store',
      workshopStatus: 'returned',
    });
    expect(await workshopList()).not.toContain(o.id);
    expect(
      (await patch(vc, `/api/service-orders/${o.id}`, { status: 'entregado' }))
        .status,
    ).toBe(200);

    const history = await t.db.query(
      `SELECT description FROM service_history
        WHERE "serviceOrderId" = $1 AND action = 'entrega_en_mano'
        ORDER BY "createdAt"`,
      [o.id],
    );
    expect(history.map((h: { description: string }) => h.description)).toEqual([
      'Recibido en el taller (entregado en mano)',
      'Devuelto a la tienda (entregado en mano)',
    ]);
  });
});
