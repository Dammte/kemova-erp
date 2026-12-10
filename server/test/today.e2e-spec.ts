import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

interface Summary {
  counts: Record<string, number | string>;
  toNotify: { total: number; rows: { id: string; days: number }[] };
  lateParts: { total: number; rows: { id: string; days: number }[] };
  uncollected: {
    total: number;
    rows: { id: string; days: number; balance: string; notices: number }[];
  };
  expiringQuotes: {
    total: number;
    rows: { id: string; code: string; validUntil: string; daysLeft: number }[];
  };
  lowStock: { total: number; rows: { sku: string; stock: number }[] } | null;
  incoming: {
    total: number;
    rows: { code: string; fromStore: string; devices: number }[];
  };
  supplierOrders: {
    total: number;
    rows: {
      reference: string;
      supplier: string;
      lines: number;
      amount: string | null;
    }[];
  } | null;
}

describe('Panel «Hoy» (GET /api/today)', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let vcStore: string;

  const send = (
    method: 'post' | 'patch',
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
  const today = async (cookie: string, query = '') => {
    const res = await t.http().get(`/api/today${query}`).set('Cookie', cookie);
    expect(res.status).toBe(200);
    return res.body as Summary;
  };
  let phone = 600000000;
  const intake = async (cookie: string, order: object = {}) => {
    phone += 1;
    const res = await send('post', cookie, '/api/service-orders/intake', {
      client: { firstName: 'Nerea', phoneNumber: String(phone) },
      device: { type: 'movil', brand: 'Xiaomi', model: 'Redmi Note 12' },
      order: {
        status: 'en_progreso',
        reportedFaults: ['battery'],
        totalPrice: 100,
        ...order,
      },
    });
    expect(res.status).toBe(201);
    return res.body.id as string;
  };
  const finish = (id: string, daysAgo: number) =>
    t.db.query(
      `UPDATE service_orders SET status = 'finalizado', "finishedAt" = now() - make_interval(days => $2) WHERE id = $1`,
      [id, daysAgo],
    );

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    vcStore = (
      await send('post', sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
      })
    ).body.id;
    await send('post', sa, '/api/users', {
      username: 'villarcayo',
      fullName: 'Tienda Villarcayo',
      email: 'vc@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: vcStore,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = 'vc@kenova.test'`,
    );
    vc = await t.login('vc@kenova.test');
  });
  afterAll(() => t.close());

  it('counts what came in and what is in progress today', async () => {
    await intake(vc, { priority: 'urgent' });
    await intake(vc);
    const { counts } = await today(vc);
    expect(counts).toMatchObject({
      received: 2,
      receivedLastWeek: 0,
      inProgress: 2,
      inProgressUrgent: 1,
    });
  });

  it('lists finished orders without a «ready» notice until one is sent', async () => {
    const id = await intake(vc);
    await finish(id, 2);
    let s = await today(vc);
    expect(s.counts.readyNotNotified).toBe(1);
    expect(s.toNotify.rows).toEqual([expect.objectContaining({ id, days: 2 })]);
    await send('post', vc, `/api/service-orders/${id}/notices`, {
      trigger: 'ready',
      body: 'Hola Nerea, ya está.',
    });
    s = await today(vc);
    expect(s.counts).toMatchObject({ ready: 1, readyNotNotified: 0 });
    expect(s.toNotify.total).toBe(0);
  });

  it('only asks to notify once a store device is back at the store', async () => {
    const id = await intake(vc);
    await finish(id, 1);
    const listed = async () =>
      (await today(vc)).toNotify.rows.some((r) => r.id === id);
    for (const [where, shown] of [
      ['at_workshop', false],
      ['to_store', false],
      ['ready_at_store', true],
    ] as const) {
      await t.db.query(
        `UPDATE service_orders SET location = $1 WHERE id = $2`,
        [where, id],
      );
      expect(await listed()).toBe(shown);
    }
  });

  it('flags parts waited for over 7 days, from when the order went into that status', async () => {
    const id = await intake(vc);
    // Waiting for parts is the workshop's status (Daniel, 2026-12-10).
    await send('patch', sa, `/api/service-orders/${id}`, {
      status: 'pendiente_piezas',
    });
    expect((await today(vc)).lateParts.total).toBe(0);
    await t.db.query(
      `UPDATE service_history SET "performedAt" = now() - interval '10 days'
        WHERE "serviceOrderId" = $1 AND action = 'cambio_estado'`,
      [id],
    );
    const s = await today(vc);
    expect(s.counts).toMatchObject({ waitingParts: 1, waitingPartsLate: 1 });
    expect(s.lateParts.rows).toEqual([
      expect.objectContaining({ id, days: 10 }),
    ]);
  });

  it('shows devices not collected after 30 days, what they owe and the notices sent', async () => {
    const id = await intake(vc, { amountPaid: 41, paymentMethod: 'cash' });
    await finish(id, 44);
    const { uncollected, counts } = await today(vc);
    expect(uncollected.rows).toEqual([
      expect.objectContaining({ id, days: 44, balance: '59.00', notices: 0 }),
    ]);
    expect(counts.collectedToday).toBe('41.00');
    expect(Number(counts.pendingBalance)).toBeGreaterThanOrEqual(59);
  });

  it('keeps a store to its own figures and stock to the partners', async () => {
    expect(
      (
        await t
          .http()
          .get(`/api/today?storeId=00000000-0000-4000-8000-000000000000`)
          .set('Cookie', vc)
      ).status,
    ).toBe(404);
    expect((await today(vc)).lowStock).toBeNull();

    await t.db.query(
      `INSERT INTO inventory (sku, name, stock, "minimalStock") VALUES ('PAN-IP13', 'Pantalla iPhone 13', 0, 2), ('BAT-OK', 'Batería con stock', 9, 2)`,
    );
    await intake(sa);
    const all = await today(sa);
    expect(all.lowStock?.rows.map((r) => r.sku)).toEqual(['PAN-IP13']);
    expect(all.counts.received).toBe(
      Number((await today(vc)).counts.received) + 1,
    );
    expect((await today(sa, `?storeId=${vcStore}`)).counts.received).toBe(
      (await today(vc)).counts.received,
    );
  });
  it('lists the shipments on their way and, for the partners, the supplier orders to receive', async () => {
    const order = await intake(vc);
    const shipped = await send('post', vc, '/api/shipments', {
      orderIds: [order],
    });
    expect(shipped.status).toBe(201);
    const all = await today(sa);
    expect(all.incoming.rows).toEqual([
      expect.objectContaining({
        code: shipped.body.code,
        fromStore: 'Villarcayo',
        devices: 1,
      }),
    ]);
    expect((await today(sa, `?storeId=${vcStore}`)).incoming.total).toBe(1);
    // The store sent it: nothing is coming its way.
    expect((await today(vc)).incoming.total).toBe(0);

    const [supplier] = await t.db.query<{ id: string }[]>(
      `INSERT INTO suppliers (name) VALUES ('RPhone B2B') RETURNING id`,
    );
    await t.db.query(
      `INSERT INTO supplier_orders ("supplierId", "externalId", reference, total, "detailUrl", state)
       VALUES ($1, '1', 'KQWERTY', 293.6, 'https://example.test/1', 'PENDIENTE'),
              ($1, '2', 'OLD', 10, 'https://example.test/2', 'RECIBIDO')`,
      [supplier.id],
    );
    expect((await today(sa)).supplierOrders).toEqual({
      total: 1,
      rows: [
        expect.objectContaining({
          reference: 'KQWERTY',
          supplier: 'RPhone B2B',
          lines: 0,
          amount: '293.60',
        }),
      ],
    });
    expect((await today(vc)).supplierOrders).toBeNull();
  });

  it('counts an order taken in just after midnight in Madrid as today', async () => {
    const before = (await today(vc)).counts.received;
    // service_orders."createdAt" holds UTC wall-clock time. 00:30 in Madrid
    // today is still the day before in UTC.
    const madrid = (time: string, days = 0) =>
      `((date_trunc('day', now() AT TIME ZONE 'Europe/Madrid') + make_interval(days => ${days}) + interval '${time}')
         AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'UTC'`;
    const justAfter = await intake(vc);
    const lastNight = await intake(vc);
    await t.db.query(
      `UPDATE service_orders SET "createdAt" = ${madrid('00:30')} WHERE id = $1`,
      [justAfter],
    );
    await t.db.query(
      `UPDATE service_orders SET "createdAt" = ${madrid('23:30', -1)} WHERE id = $1`,
      [lastNight],
    );
    const { counts } = await today(vc);
    expect(counts.received).toBe(Number(before) + 1);
  });

  it('lists open quotes that lapse within 5 days, soonest first', async () => {
    const quote = async (daysLeft: number, status = 'sent') => {
      const res = await send('post', vc, '/api/quotes', {
        clientName: 'Aitor Etxeberria',
        clientPhone: '688 450 117',
        model: 'MacBook Air M1',
        lines: [{ description: 'Reparación de placa base', unitPrice: 380 }],
      });
      expect(res.status).toBe(201);
      const id = (res.body as { id: string }).id;
      await t.db.query(
        `UPDATE quotes SET status = $2,
           "validUntil" = (now() AT TIME ZONE 'Europe/Madrid')::date + $3::int
         WHERE id = $1`,
        [id, status, daysLeft],
      );
      return id;
    };
    const inThree = await quote(3);
    const lastDay = await quote(0, 'draft');
    await quote(6); // still more than 5 days
    await quote(-1); // already expired: its own tab in Presupuestos
    await quote(2, 'accepted');
    await quote(1, 'rejected');

    const { expiringQuotes } = await today(vc);
    expect(expiringQuotes.total).toBe(2);
    expect(expiringQuotes.rows.map((r) => [r.id, r.daysLeft])).toEqual([
      [lastDay, 0],
      [inThree, 3],
    ]);
    expect((await today(sa, `?storeId=${vcStore}`)).expiringQuotes.total).toBe(
      2,
    );
  });
});
