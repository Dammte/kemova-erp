import { ORIGIN, TestContext, createTestApp } from './utils/harness';

/** Daniel, 2026-12-28: orders typed by hand in Proveedores count in Finanzas with their VAT. */
describe('Pedidos escritos a mano en Proveedores', () => {
  let t: TestContext;
  let sa: string;
  let store: string;
  let supplier: string;
  const month = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());

  const send = (
    method: 'post' | 'patch' | 'delete',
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
  const finance = async () =>
    (
      await t
        .http()
        .get(`/api/finance/summary?from=${month}&to=${month}`)
        .set('Cookie', sa)
    ).body.months[0] as { parts: string; partsGross: string; vat: string };
  const order = (reference: string, extra: object = {}) =>
    send('post', sa, '/api/supplier-orders', {
      supplierId: supplier,
      reference,
      orderDate: `${month}-10`,
      lines: [
        {
          description: 'Pantalla Poco X7',
          ref: 'PX7',
          quantity: 2,
          unitPrice: '10,00',
        },
        { description: 'Batería', quantity: 1, unitPrice: '5.50' },
      ],
      ...extra,
    });

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    store = await t.login(t.storeAdmin.email);
    supplier = (await send('post', sa, '/api/suppliers', { name: 'Tienda Y' }))
      .body.id;
  });
  afterAll(() => t.close());

  it('creates an order without a website, with its total and VAT', async () => {
    const res = await order('F-100', { shipping: '4,50', vatPct: 21 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      source: 'MANUAL',
      state: 'PENDIENTE',
      externalId: null,
      detailUrl: null,
      shipping: '4.50',
      inStock: true,
    });
    // (2 × 10 + 5.50 + 4.50) = 30 before tax → 36.30 with 21 %.
    expect(res.body.total).toBe('36.3');
    expect(res.body.lines).toHaveLength(2);
    // Typed orders do not count until received or accounted.
    expect((await finance()).parts).toBe('0.00');
  });

  it('keeps a reference once per supplier', async () => {
    const dup = await order('f-100');
    expect(dup.status).toBe(409);
    const bad = await order('F-101', { lines: [] });
    expect(bad.status).toBe(400);
    const vat = await order('F-102', { vatPct: 150 });
    expect(vat.status).toBe(400);
  });

  it('«Solo contabilizar» counts parts, carriage and VAT in Finanzas, once', async () => {
    const before = await finance();
    const id = (await order('F-200', { shipping: '5', vatPct: 10 })).body.id;
    const res = await send('post', sa, `/api/supplier-orders/${id}/account`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ state: 'RECIBIDO', inStock: false });
    const after = await finance();
    // 25.50 of parts + 5 carriage = 30.50 before tax; 10 % VAT = 3.05.
    expect(Number(after.parts) - Number(before.parts)).toBeCloseTo(30.5, 2);
    expect(Number(before.vat) - Number(after.vat)).toBeCloseTo(3.05, 2);
    // «Piezas con IVA» uses the invoice's own 10 %, not a fixed 21 %: 30.50 + 3.05.
    expect(Number(after.partsGross) - Number(before.partsGross)).toBeCloseTo(
      33.55,
      2,
    );
    // And it agrees with the VAT Finanzas deducts: gross − net of the parts.
    expect(
      Number(after.partsGross) -
        Number(after.parts) -
        (Number(before.partsGross) - Number(before.parts)),
    ).toBeCloseTo(Number(before.vat) - Number(after.vat), 2);
    // No stock was touched, and the invoice is linked.
    const [inv] = (await t.db.query(
      `SELECT i."vatPct", count(l.id)::int AS n, count(l."inventoryId")::int AS stocked
         FROM purchase_invoices i JOIN purchase_invoice_lines l ON l."invoiceId" = i.id
        WHERE i.number = 'F-200' GROUP BY i."vatPct"`,
    )) as { vatPct: string; n: number; stocked: number }[];
    expect(inv).toEqual({ vatPct: '10.00', n: 2, stocked: 0 });
    // Not twice, not received after, not deleted.
    expect(
      (await send('post', sa, `/api/supplier-orders/${id}/account`)).status,
    ).toBe(409);
    expect(
      (await send('delete', sa, `/api/supplier-orders/${id}`)).status,
    ).toBe(409);
    expect((await finance()).parts).toBe(after.parts);
  });

  it('does not count an order whose invoice number was already imported', async () => {
    const first = await send('post', sa, '/api/purchase-invoices', {
      provider: 'Tienda Y',
      number: 'F-300',
      lines: [
        {
          description: 'Pantalla',
          quantity: 1,
          unitCost: '9',
          newPart: { name: 'Pantalla F300' },
        },
      ],
    });
    expect(first.status).toBe(201);
    const dup = await order('F-300');
    expect(dup.status).toBe(409);
  });

  it('receiving a typed order enters stock and counts it with its VAT and carriage', async () => {
    const before = await finance();
    const created = (await order('F-400', { shipping: '2', vatPct: 0 })).body;
    const res = await send('post', sa, '/api/purchase-invoices', {
      provider: 'Tienda Y',
      number: 'F-400',
      supplierOrderId: created.id,
      checked: true,
      lines: created.lines.map(
        (l: {
          description: string;
          ref: string | null;
          quantity: number;
          unitPrice: string;
        }) => ({
          description: l.description,
          ref: l.ref,
          quantity: l.quantity,
          unitCost: l.unitPrice,
          newPart: { name: l.description },
        }),
      ),
    });
    expect(res.status).toBe(201);
    // The order's carriage and 0 % VAT came along without being sent.
    expect(res.body.shipping).toBe('2.00');
    const after = await finance();
    expect(Number(after.parts) - Number(before.parts)).toBeCloseTo(27.5, 2);
    expect(Number(before.vat) - Number(after.vat)).toBeCloseTo(0, 2);
    const done = (
      await t.http().get(`/api/supplier-orders/${created.id}`).set('Cookie', sa)
    ).body;
    expect(done).toMatchObject({ state: 'RECIBIDO', inStock: true });
    // Already received: cannot be counted again.
    expect(
      (await send('post', sa, `/api/supplier-orders/${created.id}/account`))
        .status,
    ).toBe(409);
  });

  it('deletes a typed order that was not received, and only that', async () => {
    const id = (await order('F-500')).body.id;
    expect(
      (await send('delete', sa, `/api/supplier-orders/${id}`)).status,
    ).toBe(204);
    expect(
      (await t.http().get(`/api/supplier-orders/${id}`).set('Cookie', sa))
        .status,
    ).toBe(404);
  });

  it('is only for the administrator', async () => {
    expect((await send('post', store, '/api/supplier-orders', {})).status).toBe(
      403,
    );
  });
});
