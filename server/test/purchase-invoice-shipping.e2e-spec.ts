import { ORIGIN, TestContext, createTestApp } from './utils/harness';

/** Daniel, 2026-12-17: a hand-typed invoice with carriage counts in Finanzas. */
describe('Purchase invoice with shipping', () => {
  let t: TestContext;
  let sa: string;
  const month = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
  const post = (url: string, body: object) =>
    t.http().post(url).set('Cookie', sa).set('Origin', ORIGIN).send(body);
  const parts = async () =>
    (
      await t
        .http()
        .get(`/api/finance/summary?from=${month}&to=${month}`)
        .set('Cookie', sa)
    ).body.months[0].parts as string;

  const lines = [
    {
      description: 'Pantalla de Vivo X90 Pro / taller',
      quantity: 1,
      unitCost: '54,55',
      newPart: { name: 'Pantalla Vivo X90 Pro' },
    },
    {
      description: 'Placa de carga Xiaomi Poco X7',
      quantity: 1,
      unitCost: '4,96',
      newPart: { name: 'Placa de carga Poco X7' },
    },
  ];

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
  });
  afterAll(() => t.close());

  it('stores the shipping and adds it to the parts of the month in Finanzas', async () => {
    expect(Number(await parts())).toBe(0);
    const res = await post('/api/purchase-invoices', {
      provider: '2SinMovil',
      number: 'INV/2026/00350',
      invoiceDate: `${month}-17`,
      shipping: '4,96',
      lines,
    });
    expect(res.status).toBe(201);
    expect(res.body.shipping).toBe('4.96');
    const [row] = (await t.db.query(
      `SELECT shipping FROM purchase_invoices WHERE number = 'INV/2026/00350'`,
    )) as { shipping: string }[];
    expect(row.shipping).toBe('4.96');
    // 54.55 + 4.96 of parts + 4.96 of carriage = 64.47, as on the invoice.
    expect(await parts()).toBe('64.47');
  });

  it('defaults to no shipping and rejects a malformed amount', async () => {
    const ok = await post('/api/purchase-invoices', {
      provider: 'Otra tienda',
      number: 'A-1',
      lines: [{ ...lines[0], newPart: { name: 'Pantalla B' } }],
    });
    expect(ok.status).toBe(201);
    expect(ok.body.shipping).toBe('0.00');
    const bad = await post('/api/purchase-invoices', {
      provider: 'Otra tienda',
      number: 'A-2',
      shipping: '4,963',
      lines: [{ ...lines[0], newPart: { name: 'Pantalla C' } }],
    });
    expect(bad.status).toBe(400);
  });
});
