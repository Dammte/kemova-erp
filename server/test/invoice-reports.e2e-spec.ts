import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/** Last month in Madrid, as AAAA-MM. */
const lastMonth = () => {
  const [y, m] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .split('-')
    .map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

describe('Facturación: a partner store month reviewed before Odoo', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let vcId: string;
  let clientId: string;
  const month = lastMonth();

  const send = (
    method: 'post' | 'patch' | 'put' | 'delete',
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
  const get = (cookie: string, url: string) =>
    t.http().get(url).set('Cookie', cookie);

  /**
   * An order of the store finished last month: paid and delivered, or
   * (`status` finalizado) still waiting at the store, unpaid.
   */
  const finished = async (
    price: number,
    status: 'entregado' | 'finalizado' = 'entregado',
  ) => {
    const id = (
      await send('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: price,
        amountPaid: status === 'entregado' ? price : 0,
      })
    ).body.id as string;
    await send('patch', sa, `/api/service-orders/${id}`, {
      status,
      result: 'repaired',
      workDone: 'Reparada',
    });
    await t.db.query(
      `UPDATE service_orders
          SET "finishedAt" = ($2 || '-15 12:00')::timestamp AT TIME ZONE 'Europe/Madrid',
              "deliveredAt" = CASE WHEN "deliveredAt" IS NULL THEN NULL
                                   ELSE ($2 || '-16 12:00')::timestamp AT TIME ZONE 'Europe/Madrid' END
        WHERE id = $1`,
      [id, month],
    );
    return id;
  };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    vcId = (
      await send('post', sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
      })
    ).body.id;
    await send('patch', sa, `/api/stores/${vcId}`, {
      commissionType: 'fixed',
      commissionValue: 20,
      taxId: 'B09123456',
    });
    await send('post', sa, '/api/users', {
      username: 'villarcayo',
      fullName: 'Tienda Villarcayo',
      email: 'vc@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: vcId,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = 'vc@kenova.test'`,
    );
    vc = await t.login('vc@kenova.test');
    clientId = (await send('post', vc, '/api/clients', { firstName: 'Iker' }))
      .body.id;
  });
  afterAll(() => t.close());

  it('reviews the month, leaves an order out, freezes it and records the Odoo number', async () => {
    const screen = await finished(119);
    const warrantyLike = await finished(30);
    // Daniel, 2026-12-10: invoiced once finished, on its price, even if the
    // store has not delivered it nor charged for it yet.
    const waiting = await finished(59, 'finalizado');
    // Not repaired and free of charge: nothing to invoice.
    await finished(0, 'finalizado');

    const before = await get(sa, `/api/invoice-reports?month=${month}`);
    expect(before.status).toBe(200);
    expect(before.body).toHaveLength(1);
    expect(before.body[0]).toMatchObject({
      id: null,
      // The Odoo sheet finds the customer by the store's NIF.
      store: { id: vcId, name: 'Villarcayo', taxId: 'B09123456' },
      status: null,
      orders: 3,
      toKenova: '148.00',
    });
    expect(
      before.body[0].lines.find(
        (l: { orderId: string }) => l.orderId === waiting,
      ),
    ).toMatchObject({
      price: '59.00',
      commissionAmount: '20.00',
      toKenova: '39.00',
    });

    const opened = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month,
    });
    expect(opened.status).toBe(201);
    expect(opened.body.status).toBe('review');
    const id = opened.body.id as string;

    // The reason is optional (Daniel, 2026-12-10).
    const noReason = await send(
      'put',
      sa,
      `/api/invoice-reports/${id}/exclusions/${warrantyLike}`,
      {},
    );
    expect(noReason.status).toBe(200);
    expect(
      noReason.body.lines.find(
        (l: { orderId: string }) => l.orderId === warrantyLike,
      ).excluded,
    ).toEqual({ reason: '' });

    const out = await send(
      'put',
      sa,
      `/api/invoice-reports/${id}/exclusions/${warrantyLike}`,
      { reason: 'Garantía de otra orden' },
    );
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({ orders: 2, toKenova: '138.00' });
    expect(
      out.body.lines.find(
        (l: { orderId: string }) => l.orderId === warrantyLike,
      ).excluded,
    ).toEqual({ reason: 'Garantía de otra orden' });

    // Finanzas counts what is invoiced: the order left out does not count.
    const finance = await get(
      sa,
      `/api/finance/summary?from=${month}&to=${month}`,
    );
    expect(finance.body.months[0]).toMatchObject({
      partnerIncome: '138.00',
      commissions: '40.00',
    });

    const ready = await send('post', sa, `/api/invoice-reports/${id}/ready`);
    expect(ready.status).toBe(201);
    expect(ready.body).toMatchObject({ status: 'ready', orders: 2 });

    // Frozen: a later change to the order does not touch what was reviewed.
    await t.db.query(
      `UPDATE service_orders SET "totalPrice" = 200 WHERE id = $1`,
      [screen],
    );
    const still = await get(sa, `/api/invoice-reports?month=${month}`);
    expect(still.body[0]).toMatchObject({ toKenova: '138.00', orders: 2 });
    expect(
      (
        await send(
          'delete',
          sa,
          `/api/invoice-reports/${id}/exclusions/${warrantyLike}`,
        )
      ).status,
    ).toBe(409);

    const registered = await send(
      'post',
      sa,
      `/api/invoice-reports/${id}/registered`,
      { odooRef: 'INV/2026/00012' },
    );
    expect(registered.status).toBe(201);
    expect(registered.body).toMatchObject({
      status: 'registered',
      odooRef: 'INV/2026/00012',
    });
    const back = await send('post', sa, `/api/invoice-reports/${id}/review`);
    expect(back.status).toBe(409);
    expect(back.body.message).toMatch(/rectificativa/);

    const history = await get(sa, '/api/invoice-reports/history');
    expect(history.body).toEqual([
      expect.objectContaining({
        month,
        status: 'registered',
        orders: 2,
        toKenova: '138.00',
      }),
    ]);
  });

  it('is only for the owner', async () => {
    expect((await get(vc, `/api/invoice-reports?month=${month}`)).status).toBe(
      403,
    );
    expect(
      (
        await send('post', vc, '/api/invoice-reports', {
          storeId: vcId,
          month,
        })
      ).status,
    ).toBe(403);
  });

  it('does not close a month that has not ended', async () => {
    const now = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    const opened = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: now,
    });
    expect(opened.status).toBe(201);
    const ready = await send(
      'post',
      sa,
      `/api/invoice-reports/${opened.body.id}/ready`,
    );
    expect(ready.status).toBe(400);
  });
  it('cancels a report in review, owner only, and frees the store', async () => {
    const now = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    const opened = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: now,
    });
    const id = opened.body.id as string;
    expect(
      (await send('delete', vc, `/api/invoice-reports/${id}`)).status,
    ).toBe(403);
    const gone = await send('delete', sa, `/api/invoice-reports/${id}`);
    expect(gone.status).toBe(200);
    expect(gone.body.status).toBeNull();
    expect(
      (await send('delete', sa, `/api/invoice-reports/${id}`)).status,
    ).toBe(404);
  });
});
