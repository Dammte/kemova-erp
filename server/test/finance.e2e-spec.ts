import { ORIGIN, TestContext, createTestApp } from './utils/harness';

const month = (offset: number) => {
  const [y, m] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .split('-')
    .map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

describe('Finanzas: costs and the profit of each month', () => {
  let t: TestContext;
  let sa: string;
  const now = month(0);
  const before = month(-1);

  const send = (
    method: 'post' | 'patch' | 'delete',
    url: string,
    body: object = {},
  ) => t.http()[method](url).set('Cookie', sa).set('Origin', ORIGIN).send(body);
  const get = (url: string) => t.http().get(url).set('Cookie', sa);

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
  });
  afterAll(() => t.close());

  it('creates each month of a recurring cost on its own, as pending, once', async () => {
    const rent = await send('post', '/api/finance/recurring', {
      concept: 'Alquiler (subarriendo)',
      category: 'rent',
      amount: 400,
      vatPct: 21,
      dayOfMonth: 1,
      startMonth: before,
    });
    expect(rent.status).toBe(201);
    await send('post', '/api/finance/recurring', {
      concept: 'Cuota de autónomos',
      category: 'social_security',
      amount: 90,
      vatPct: 0,
      startMonth: before,
    });

    const list = await get(`/api/finance/expenses?month=${before}`);
    expect(list.status).toBe(200);
    expect(list.body).toEqual([
      expect.objectContaining({
        concept: 'Alquiler (subarriendo)',
        amount: '400.00',
        status: 'pending',
        date: `${before}-01`,
      }),
      expect.objectContaining({ concept: 'Cuota de autónomos' }),
    ]);
    // Reading again does not double anything.
    await get(`/api/finance/expenses?month=${before}`);
    const [{ n }] = await t.db.query(
      `SELECT count(*)::int AS n FROM expenses WHERE month = $1`,
      [before],
    );
    expect(n).toBe(2);

    const paid = await send(
      'patch',
      `/api/finance/expenses/${list.body[0].id}`,
      { status: 'paid' },
    );
    expect(paid.body).toMatchObject({ status: 'paid', paidOn: `${before}-01` });

    const del = await send(
      'delete',
      `/api/finance/expenses/${list.body[0].id}`,
    );
    expect(del.status).toBe(400);
  });

  it('works out income, costs, profit, VAT and IRPF of each month', async () => {
    const [{ id: mainId }] = await t.db.query(
      `SELECT id FROM stores WHERE "isMain"`,
    );
    // A one-off cost with VAT, paid.
    await send('post', '/api/finance/expenses', {
      concept: 'Estación de soldadura',
      category: 'tools',
      amount: 100,
      date: `${before}-10`,
      status: 'paid',
    });
    // 242 € charged at the workshop last month.
    const [{ id: userId }] = await t.db.query(`SELECT id FROM users LIMIT 1`);
    const clientId = (await send('post', '/api/clients', { firstName: 'Ana' }))
      .body.id;
    const orderId = (
      await send('post', '/api/service-orders', { clientId, totalPrice: 242 })
    ).body.id;
    await t.db.query(
      `INSERT INTO order_payments ("orderId", "storeId", kind, method, amount, "createdById", "createdAt")
       VALUES ($1, $2, 'charge', 'card', 242, $3, ($4 || '-12 12:00')::timestamp AT TIME ZONE 'Europe/Madrid')`,
      [orderId, mainId, userId, before],
    );

    const res = await get(`/api/finance/summary?from=${before}&to=${now}`);
    expect(res.status).toBe(200);
    expect(res.body.months[0]).toMatchObject({
      month: before,
      directIncome: '242.00',
      income: '200.00',
      // 400 rent + 90 fee + 100 tools.
      expenses: '590.00',
      fixedExpenses: '490.00',
      profit: '-390.00',
      // 42 charged − 84 on the rent − 21 on the tools.
      vat: '-63.00',
      irpf: '0.00',
    });
    expect(res.body.months).toHaveLength(2);
  });

  it('adds the till entries and exits marked «Cuenta en Finanzas», and only those', async () => {
    const add = (body: object) =>
      send('post', '/api/cash/movements', { kind: 'in', ...body });
    const sale = await add({
      amount: 60,
      reason: 'Venta de una funda',
      inFinance: true,
    });
    expect(sale.status).toBe(201);
    // Change brought from the bank: cash moved around, not income.
    await add({ amount: 200, reason: 'Cambio del banco' });
    const cable = await add({
      kind: 'out',
      amount: 15,
      reason: 'Cable para el taller',
    });

    const day = await get('/api/cash/day');
    expect(day.body.store.isMain).toBe(true);
    expect(day.body.movements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: sale.body.id, inFinance: true }),
        expect.objectContaining({ id: cable.body.id, inFinance: false }),
      ]),
    );

    const marked = await send('patch', `/api/cash/movements/${cable.body.id}`, {
      inFinance: true,
    });
    expect(marked.body).toEqual({ id: cable.body.id, inFinance: true });

    const summary = async () =>
      (await get(`/api/finance/summary?from=${now}&to=${now}`)).body;
    const s = await summary();
    expect(s.months[0].cash).toBe('45.00');
    expect(s.totals.cash).toBe('45.00');

    // Unmarking takes it out again.
    await send('patch', `/api/cash/movements/${sale.body.id}`, {
      inFinance: false,
    });
    const after = await summary();
    expect(after.months[0].cash).toBe('-15.00');
    expect(Number(after.months[0].profit)).toBeCloseTo(
      Number(s.months[0].profit) - 60,
    );

    // A partner store's till is the store's money, never Kemova's.
    const store = (
      await send('post', '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
      })
    ).body.id;
    const partner = await add({
      storeId: store,
      amount: 10,
      reason: 'x',
      inFinance: true,
    });
    expect(partner.status).toBe(400);
    const plain = await add({ storeId: store, amount: 10, reason: 'Fondo' });
    expect(
      (
        await send('patch', `/api/cash/movements/${plain.body.id}`, {
          inFinance: true,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send(
          'patch',
          '/api/cash/movements/00000000-0000-4000-8000-000000000000',
          { inFinance: true },
        )
      ).status,
    ).toBe(404);
  });

  it('is only for the owner', async () => {
    expect((await t.http().get('/api/finance/summary')).status).toBe(401);
  });

  it('changes a fixed cost and a month of it, which stays in its month (Daniel, 2026-12-18)', async () => {
    const r = await send('post', '/api/finance/recurring', {
      concept: 'Software',
      category: 'tools',
      amount: 10,
      vatPct: 21,
      startMonth: before,
    });
    const changed = await send('patch', `/api/finance/recurring/${r.body.id}`, {
      amount: 12.5,
      dayOfMonth: 5,
      concept: 'Software de taller',
    });
    expect(changed.body).toMatchObject({
      amount: '12.50',
      dayOfMonth: 5,
      concept: 'Software de taller',
    });
    const [m] = (
      await get(`/api/finance/expenses?month=${before}`)
    ).body.filter((e: { concept: string }) => e.concept.startsWith('Software'));
    // The month already noted keeps what it had, and can be changed on its own.
    expect(m.amount).toBe('10.00');
    const day = `${before}-15`;
    const edited = await send('patch', `/api/finance/expenses/${m.id}`, {
      amount: 11,
      date: day,
    });
    expect(edited.body).toMatchObject({
      amount: '11.00',
      date: day,
      month: before,
    });
    const out = await send('patch', `/api/finance/expenses/${m.id}`, {
      date: `${now}-02`,
    });
    expect(out.status).toBe(400);
  });
});
