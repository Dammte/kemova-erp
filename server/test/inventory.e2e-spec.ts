import { ORIGIN, TestContext, createTestApp } from './utils/harness';

describe('Inventory and parts consumption', () => {
  let t: TestContext;
  let cookie: string;
  let orderId: string;

  const post = (url: string, body: object) =>
    t.http().post(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
  const part = async (sku: string, stock: number) =>
    (
      await post('/api/inventory', {
        sku,
        name: `Pieza ${sku}`,
        stock,
        costPrice: '12,50',
        salesPrice: '30',
      })
    ).body;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.login(t.superAdmin.email);
    const c = (await post('/api/clients', { firstName: 'i', lastName: 'i' }))
      .body;
    orderId = (await post('/api/service-orders', { clientId: c.id })).body.id;
  });
  afterAll(() => t.close());

  it('validates stock and prices', async () => {
    expect(
      (await post('/api/inventory', { sku: 'N1', name: 'x', stock: -1 }))
        .status,
    ).toBe(400);
    expect(
      (
        await post('/api/inventory', {
          sku: 'N2',
          name: 'x',
          costPrice: 'diez euros',
        })
      ).status,
    ).toBe(400);
    expect(
      (await post('/api/inventory', { sku: 'N3', name: 'x', stock: 1.5 }))
        .status,
    ).toBe(400);
    const ok = await post('/api/inventory', {
      sku: 'N4',
      name: 'x',
      stock: 3,
      costPrice: 9.99,
      salesPrice: 20,
    });
    expect(ok.status).toBe(201);
    expect(ok.body.costPrice).toBe('9.99');
    expect(ok.body.createdBy).toBe(t.superAdmin.id);
  });

  it('stores the cost as a number that can be summed', async () => {
    const p = await part('SUM1', 1);
    expect(p.costPrice).toBe('12.5');
    const [row] = await t.db.query(
      `SELECT pg_typeof("costPrice")::text AS type, "costPrice" * 2 AS double
         FROM inventory WHERE id = $1`,
      [p.id],
    );
    expect(row.type).toBe('numeric');
    expect(Number(row.double)).toBe(25);
    const read = await t
      .http()
      .get(`/api/inventory/${p.id}`)
      .set('Cookie', cookie);
    expect(read.body.costPrice).toBe('12.5');
  });

  it('counts every unit under concurrency, even past zero', async () => {
    const p = await part('LAST1', 1);
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        post(`/api/service-orders/${orderId}/consume-parts`, {
          parts: [{ inventoryId: p.id, quantity: 1 }],
        }),
      ),
    );
    const codes = results.map((r) => r.status).sort();
    expect(codes).toEqual([200, 200, 200, 200, 200, 200]);
    const [row] = await t.db.query(
      `SELECT stock FROM inventory WHERE id = $1`,
      [p.id],
    );
    expect(row.stock).toBe(-5);
  });

  it('many parallel consumptions add up exactly', async () => {
    const p = await part('MANY', 20);
    await Promise.all(
      Array.from({ length: 10 }, () =>
        post(`/api/service-orders/${orderId}/consume-parts`, {
          parts: [{ inventoryId: p.id, quantity: 2 }],
        }),
      ),
    );
    const [row] = await t.db.query(
      `SELECT stock FROM inventory WHERE id = $1`,
      [p.id],
    );
    expect(row.stock).toBe(0);
  });

  it('lets a part go below zero and records it (Avisar y dejar)', async () => {
    const a = await part('A1', 5);
    const b = await part('B1', 1);
    const res = await post(`/api/service-orders/${orderId}/consume-parts`, {
      parts: [
        { inventoryId: a.id, quantity: 2 },
        { inventoryId: b.id, quantity: 3 },
      ],
    });
    expect(res.status).toBe(200);
    const rows = await t.db.query(
      `SELECT sku, stock FROM inventory WHERE id IN ($1, $2) ORDER BY sku`,
      [a.id, b.id],
    );
    expect(rows).toEqual([
      { sku: 'A1', stock: 3 },
      { sku: 'B1', stock: -2 },
    ]);
    const [move] = await t.db.query(
      `SELECT quantity, "stockAfter" FROM stock_movements WHERE "inventoryId" = $1 AND kind = 'order'`,
      [b.id],
    );
    expect(move).toEqual({ quantity: -3, stockAfter: -2 });
  });

  it('records the consumption on the order history with its author', async () => {
    const a = await part('H1', 4);
    const res = await post(`/api/service-orders/${orderId}/consume-parts`, {
      parts: [{ inventoryId: a.id, quantity: 3 }],
    });
    expect(res.status).toBe(200);
    expect(res.body.parts).toEqual([
      { inventoryId: a.id, name: 'Pieza H1', quantity: 3, stock: 1 },
    ]);
    const hist = await t
      .http()
      .get(`/api/service-history/order/${orderId}`)
      .set('Cookie', cookie);
    const entry = hist.body.find(
      (h: any) =>
        h.action === 'piezas_usadas' && h.description.includes('Pieza H1'),
    );
    expect(entry.performedBy.id).toBe(t.superAdmin.id);
    expect(entry.description).toMatch(/^Repuestos? utilizados?: .*Pieza H1/);
  });

  it('bulk import adds stock atomically instead of overwriting it', async () => {
    const p = await part('BULK', 1);
    await Promise.all(
      Array.from({ length: 5 }, () =>
        post('/api/inventory/bulk', [
          { sku: 'bulk', name: 'Pieza BULK', stock: 2, costPrice: '3' },
        ]),
      ),
    );
    const [row] = await t.db.query(
      `SELECT stock FROM inventory WHERE id = $1`,
      [p.id],
    );
    expect(row.stock).toBe(11);
    const bad = await post('/api/inventory/bulk', [{ name: 'x', stock: -3 }]);
    expect(bad.status).toBe(400);
  });

  it('only accepts real PDFs for AI import', async () => {
    const res = await t
      .http()
      .post('/api/inventory/import/analyze')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .attach('file', Buffer.from('<html>not a pdf</html>'), {
        filename: 'factura.pdf',
        contentType: 'application/pdf',
      });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/PDF/);
  });

  it('rejects uploads over 10 MB without buffering them', async () => {
    const big = Buffer.concat([
      Buffer.from('%PDF-1.4\n'),
      Buffer.alloc(11 * 1024 * 1024),
    ]);
    const res = await t
      .http()
      .post('/api/inventory/import/analyze')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .attach('file', big, {
        filename: 'grande.pdf',
        contentType: 'application/pdf',
      });
    expect(res.status).toBe(413);
  });

  it('deleting a part is a soft delete', async () => {
    const p = await part('DEL', 1);
    expect(
      (
        await t
          .http()
          .delete(`/api/inventory/${p.id}`)
          .set('Cookie', cookie)
          .set('Origin', ORIGIN)
      ).status,
    ).toBe(204);
    expect(
      (await t.http().get(`/api/inventory/${p.id}`).set('Cookie', cookie))
        .status,
    ).toBe(404);
    const [row] = await t.db.query(
      `SELECT "deletedAt" FROM inventory WHERE id = $1`,
      [p.id],
    );
    expect(row.deletedAt).not.toBeNull();
  });

  describe('finishing an order with the parts used', () => {
    const idOf = async (url: string, body: object) =>
      ((await post(url, body)).body as { id: string }).id;
    const newPart = async (sku: string, stock: number) =>
      ((await part(sku, stock)) as { id: string }).id;
    const stock = async (id: string) =>
      (
        await t.db.query<{ stock: number }[]>(
          `SELECT stock FROM inventory WHERE id = $1`,
          [id],
        )
      )[0].stock;
    const finish = async (parts: object[]) => {
      const clientId = await idOf('/api/clients', { firstName: 'f' });
      const id = await idOf('/api/service-orders', { clientId });
      const res = await t
        .http()
        .patch(`/api/service-orders/${id}`)
        .set('Cookie', cookie)
        .set('Origin', ORIGIN)
        .send({
          status: 'finalizado',
          result: 'repaired',
          workDone: 'Pantalla nueva',
          parts,
        });
      const [order] = await t.db.query<{ status: string }[]>(
        `SELECT status FROM service_orders WHERE id = $1`,
        [id],
      );
      return {
        status: res.status,
        body: res.body as {
          message?: string;
          serviceHistory?: { action: string }[];
        },
        orderStatus: order.status,
      };
    };

    it('takes the parts out of stock in the same step', async () => {
      const p = await newPart('FIN1', 3);
      const res = await finish([{ inventoryId: p, quantity: 2 }]);
      expect(res.status).toBe(200);
      expect(res.orderStatus).toBe('finalizado');
      expect(await stock(p)).toBe(1);
      expect(res.body.serviceHistory?.map((h) => h.action)).toContain(
        'piezas_usadas',
      );
    });

    it('finishes the order with a part not in stock: its stock goes negative', async () => {
      const a = await newPart('FIN2', 5);
      const b = await newPart('FIN3', 0);
      const res = await finish([
        { inventoryId: a, quantity: 1 },
        { inventoryId: b, quantity: 1 },
      ]);
      expect(res.status).toBe(200);
      expect(res.orderStatus).toBe('finalizado');
      expect(await stock(a)).toBe(4);
      expect(await stock(b)).toBe(-1);
    });
  });

  it('is for the partners only: a partner store account cannot see or change stock', async () => {
    const store = await t.login(t.storeAdmin.email);
    const asStore = (method: 'get' | 'post', url: string) =>
      t
        .http()
        [method](url)
        .set('Cookie', store)
        .set('Origin', ORIGIN)
        .send({ sku: 'S1', name: 'x' });
    expect((await asStore('get', '/api/inventory')).status).toBe(403);
    expect((await asStore('post', '/api/inventory')).status).toBe(403);
  });

  it('keeps a history of every stock change, newest first', async () => {
    const p = await part('MOV1', 4);
    const patch = (body: object) =>
      t
        .http()
        .patch(`/api/inventory/${p.id}`)
        .set('Cookie', cookie)
        .set('Origin', ORIGIN)
        .send(body);
    expect(
      (
        await post(`/api/service-orders/${orderId}/consume-parts`, {
          parts: [{ inventoryId: p.id, quantity: 1 }],
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await post('/api/inventory/bulk', [
          { sku: 'MOV1', name: 'Pieza MOV1', stock: 5, costPrice: '3' },
        ])
      ).status,
    ).toBe(201);
    expect((await patch({ stock: 6 })).status).toBe(200);
    // Editing other fields, or typing the same stock, adds nothing.
    expect((await patch({ ubication: 'Estante B2', stock: 6 })).status).toBe(
      200,
    );

    const res = await t
      .http()
      .get(`/api/inventory/${p.id}/movements`)
      .set('Cookie', cookie);
    expect(res.status).toBe(200);
    const [{ code }] = await t.db.query(
      `SELECT code FROM service_orders WHERE id = $1`,
      [orderId],
    );
    expect(
      res.body.map((m: any) => [m.kind, m.quantity, m.stockAfter, m.orderCode]),
    ).toEqual([
      ['adjust', -2, 6, null],
      ['purchase', 5, 8, null],
      ['order', -1, 3, code],
      ['initial', 4, 4, null],
    ]);
    expect(res.body[0].userName).toEqual(expect.any(String));
  });

  it('records nothing when a consumption fails', async () => {
    // All or nothing: a missing part undoes the one taken before it.
    const p = await part('MOV2', 1);
    const res = await post(`/api/service-orders/${orderId}/consume-parts`, {
      parts: [
        { inventoryId: p.id, quantity: 2 },
        { inventoryId: 'ffffffff-ffff-4fff-bfff-ffffffffffff', quantity: 1 },
      ],
    });
    expect(res.status).toBe(404);
    const rows = await t.db.query(
      `SELECT kind FROM stock_movements WHERE "inventoryId" = $1`,
      [p.id],
    );
    expect(rows).toEqual([{ kind: 'initial' }]);
    const [row] = await t.db.query(
      `SELECT stock FROM inventory WHERE id = $1`,
      [p.id],
    );
    expect(row.stock).toBe(1);
  });
});
