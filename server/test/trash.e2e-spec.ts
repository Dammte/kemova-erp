import { ORIGIN, TestContext, createTestApp } from './utils/harness';

interface Item {
  kind: string;
  id: string;
  title: string;
  detail: string | null;
  deletedBy: string | null;
}

describe('Papelera (R2 3.10)', () => {
  let t: TestContext;
  let sa: string;
  let store: string;
  let clientId: string;
  let orderId: string;
  let orderCode: string;
  let partId: string;

  const send = (
    method: 'post' | 'delete',
    cookie: string,
    url: string,
    body: object = {},
  ) =>
    t
      .http()
      [method](url)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .send(body);
  const trash = async (query = '') =>
    (await t.http().get(`/api/trash${query}`).set('Cookie', sa)).body as {
      items: Item[];
      total: number;
    };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    store = await t.login(t.storeAdmin.email);
    clientId = (
      await send('post', sa, '/api/clients', {
        firstName: 'Lucía',
        lastName: 'Gómez',
        phoneNumber: '600111222',
      })
    ).body.id;
    const deviceId = (
      await send('post', sa, '/api/devices', {
        type: 'movil',
        brand: 'Apple',
        model: 'iPhone 13',
        clientId,
      })
    ).body.id;
    const order = (
      await send('post', sa, '/api/service-orders', {
        clientId,
        deviceId,
        totalPrice: 120,
      })
    ).body;
    orderId = order.id;
    orderCode = order.code;
    partId = (
      await send('post', sa, '/api/inventory', {
        sku: 'BAT-IP13',
        name: 'Batería iPhone 13',
        stock: 1,
      })
    ).body.id;
  });
  afterAll(() => t.close());

  it('starts empty, and only the partners see it', async () => {
    expect(await trash()).toEqual({ items: [], total: 0 });
    const res = await t.http().get('/api/trash').set('Cookie', store);
    expect(res.status).toBe(403);
  });

  it('lists what was deleted, newest first, with who deleted it', async () => {
    expect(
      (await send('delete', sa, `/api/service-orders/${orderId}`)).status,
    ).toBe(204);
    await send('delete', sa, `/api/inventory/${partId}`);
    await send('delete', sa, `/api/clients/${clientId}`);

    const { items, total } = await trash();
    expect(total).toBe(3);
    expect(items.map((i) => [i.kind, i.title, i.detail])).toEqual([
      ['client', 'Lucía Gómez', '600111222'],
      ['part', 'Batería iPhone 13', 'BAT-IP13'],
      ['order', orderCode, 'Lucía Gómez · Apple iPhone 13'],
    ]);
    const [{ fullName }] = await t.db.query(
      `SELECT "fullName" FROM users WHERE id = $1`,
      [t.superAdmin.id],
    );
    expect(items.map((i) => i.deletedBy)).toEqual([
      fullName,
      fullName,
      fullName,
    ]);
  });

  it('filters by kind and by text', async () => {
    expect((await trash('?kind=part')).items.map((i) => i.id)).toEqual([
      partId,
    ]);
    expect((await trash('?q=lucía')).items.map((i) => i.kind)).toEqual([
      'client',
      'order',
    ]);
    expect((await trash('?kind=nope')).total).toBe(3);
  });

  it('restores an order with its number, and it leaves the bin', async () => {
    const res = await send('post', sa, `/api/trash/order/${orderId}/restore`);
    expect(res.status).toBe(204);
    const order = await t
      .http()
      .get(`/api/service-orders/${orderId}`)
      .set('Cookie', sa);
    expect(order.status).toBe(200);
    expect(order.body.code).toBe(orderCode);
    expect((await trash()).items.map((i) => i.kind)).toEqual([
      'client',
      'part',
    ]);
    const audit = await t.db.query(
      `SELECT action FROM audit_events WHERE "entityId" = $1 ORDER BY "createdAt"`,
      [orderId],
    );
    expect(audit.map((r: { action: string }) => r.action)).toContain(
      'SERVICE_ORDER_RECOVERED',
    );
  });

  it('restores a client and a part', async () => {
    await send('post', sa, `/api/trash/client/${clientId}/restore`);
    await send('post', sa, `/api/trash/part/${partId}/restore`);
    expect(await trash()).toEqual({ items: [], total: 0 });
    const client = await t
      .http()
      .get(`/api/clients/${clientId}`)
      .set('Cookie', sa);
    expect(client.status).toBe(200);
  });

  it('does not delete an order that keeps money taken or is in a frozen invoice', async () => {
    const fresh = async () =>
      (
        await send('post', sa, '/api/service-orders', {
          clientId,
          totalPrice: 80,
        })
      ).body.id as string;
    const paidOrder = await fresh();
    const pay = (body: object) =>
      send('post', sa, `/api/service-orders/${paidOrder}/payments`, {
        method: 'cash',
        ...body,
      });
    const charge = await pay({ kind: 'charge', amount: 30 });
    expect(charge.status).toBe(201);
    const refused = await send(
      'delete',
      sa,
      `/api/service-orders/${paidOrder}`,
    );
    expect(refused.status).toBe(400);
    expect(refused.body.message).toMatch(/30,00 € cobrados/);
    // Once given back, it can go.
    expect(
      (
        await pay({
          kind: 'refund',
          amount: 30,
          note: 'Devuelto',
          refundOf: charge.body.id,
        })
      ).status,
    ).toBe(201);
    expect(
      (await send('delete', sa, `/api/service-orders/${paidOrder}`)).status,
    ).toBe(204);

    const invoiced = await fresh();
    const [{ storeId }] = await t.db.query(
      `SELECT "storeId" FROM service_orders WHERE id = $1`,
      [invoiced],
    );
    await t.db.query(
      `INSERT INTO invoice_reports ("storeId", month, status, lines)
       VALUES ($1, '2026-11', 'registered', $2::jsonb)`,
      [storeId, JSON.stringify([{ orderId: invoiced, orderCode: 'X' }])],
    );
    const frozen = await send('delete', sa, `/api/service-orders/${invoiced}`);
    expect(frozen.status).toBe(400);
    expect(frozen.body.message).toMatch(/facturada en Odoo/);
  });

  it('erases for good what nothing depends on, so its DNI and IMEI can be typed again', async () => {
    const dni = '12345678Z';
    const imei = '356789012340001';
    const wrong = (
      await send('post', sa, '/api/clients', {
        firstName: 'Adrián',
        lastName: 'Prueba',
        dni,
      })
    ).body.id as string;
    const device = (
      await send('post', sa, '/api/devices', {
        type: 'movil',
        brand: 'Samsung',
        model: 'Galaxy A54',
        imei,
        clientId: wrong,
      })
    ).body.id as string;
    const order = (
      await send('post', sa, '/api/service-orders', {
        clientId: wrong,
        deviceId: device,
        totalPrice: 105,
      })
    ).body as { id: string; code: string };
    // Only from the bin.
    expect(
      (await send('delete', sa, `/api/trash/order/${order.id}`)).status,
    ).toBe(404);
    expect(
      (await send('delete', sa, `/api/service-orders/${order.id}`)).status,
    ).toBe(204);
    expect((await send('delete', sa, `/api/clients/${wrong}`)).status).toBe(
      204,
    );
    // A client goes once it has no orders, not even in the bin.
    const early = await send('delete', sa, `/api/trash/client/${wrong}`);
    expect(early.status).toBe(409);
    expect(early.body.message).toMatch(/Tiene órdenes/);
    expect(
      (await send('delete', store, `/api/trash/order/${order.id}`)).status,
    ).toBe(403);

    expect(
      (await send('delete', sa, `/api/trash/order/${order.id}`)).status,
    ).toBe(204);
    expect(
      await t.db.query(`SELECT id FROM service_orders WHERE id = $1`, [
        order.id,
      ]),
    ).toEqual([]);
    expect(
      await t.db.query(`SELECT id FROM devices WHERE id = $1`, [device]),
    ).toEqual([]);
    expect(
      (await send('delete', sa, `/api/trash/client/${wrong}`)).status,
    ).toBe(204);
    expect(
      (await trash()).items.some((i) => i.id === wrong || i.id === order.id),
    ).toBe(false);
    const [audit] = await t.db.query(
      `SELECT metadata FROM audit_events WHERE action = 'SERVICE_ORDER_PURGED' AND "entityId" = $1`,
      [order.id],
    );
    expect(audit.metadata).toEqual({ code: order.code });

    // The same person and phone can be typed in again.
    const again = await send('post', sa, '/api/clients', {
      firstName: 'Adrián',
      dni,
    });
    expect(again.status).toBe(201);
    const phone = await send('post', sa, '/api/devices', {
      type: 'movil',
      brand: 'Samsung',
      model: 'Galaxy A54',
      imei,
      clientId: again.body.id,
    });
    expect(phone.status).toBe(201);
  });

  it('keeps for good an order whose money went through the till', async () => {
    const id = (
      await send('post', sa, '/api/service-orders', {
        clientId,
        totalPrice: 50,
      })
    ).body.id as string;
    const pay = (body: object) =>
      send('post', sa, `/api/service-orders/${id}/payments`, {
        method: 'cash',
        ...body,
      });
    const charge = await pay({ kind: 'charge', amount: 20 });
    await pay({
      kind: 'refund',
      amount: 20,
      note: 'Devuelto',
      refundOf: charge.body.id,
    });
    expect((await send('delete', sa, `/api/service-orders/${id}`)).status).toBe(
      204,
    );
    const res = await send('delete', sa, `/api/trash/order/${id}`);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/cobros o devoluciones/);
    // It can still be restored.
    expect(
      (await send('post', sa, `/api/trash/order/${id}/restore`)).status,
    ).toBe(204);
  });

  it('refuses what is not in the bin, an unknown kind, and a store', async () => {
    const twice = await send('post', sa, `/api/trash/part/${partId}/restore`);
    expect(twice.status).toBe(404);
    expect(twice.body.message).toBe('No está en la papelera');
    const kind = await send('post', sa, `/api/trash/user/${partId}/restore`);
    expect(kind.status).toBe(400);
    const byStore = await send(
      'post',
      store,
      `/api/trash/part/${partId}/restore`,
    );
    expect(byStore.status).toBe(403);
  });
});
