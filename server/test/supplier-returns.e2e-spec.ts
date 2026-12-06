import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

interface Detail {
  id: string;
  code: string;
  status: string;
  expected: string;
  creditAmount: string | null;
  difference: string | null;
  units: number;
  items: {
    id: string;
    sku: string;
    quantity: number;
    unitCost: string;
    reason: string;
    fromStock: boolean;
    stock: number | null;
  }[];
}

/** Daniel, 2026-12-06: Proveedores › Devoluciones. */
describe('Supplier returns (Proveedores › Devoluciones)', () => {
  let t: TestContext;
  let sa: string;
  let supplierId: string;

  const send = (
    method: 'post' | 'patch' | 'delete' | 'get',
    url: string,
    body: object = {},
    cookie = sa,
  ) =>
    t
      .http()
      [method](url)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .send(body);
  const part = async (sku: string, stock: number, costPrice = '12,50') =>
    (
      await send('post', '/api/inventory', {
        sku,
        name: `Pieza ${sku}`,
        stock,
        costPrice,
      })
    ).body.id as string;
  const stockOf = async (id: string) =>
    (await send('get', `/api/inventory/${id}`)).body.stock as number;
  const draft = async () =>
    (await send('post', '/api/supplier-returns', { supplierId }))
      .body as Detail;

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    supplierId = (await send('post', '/api/suppliers', { name: 'RPhone' })).body
      .id;
  });
  afterAll(() => t.close());

  it('collects parts in one draft per supplier, without touching the stock', async () => {
    const screen = await part('RET-1', 5);
    const battery = await part('RET-2', 2, '8');
    const d = await draft();
    expect(d).toMatchObject({
      code: expect.stringMatching(/^DV-\d{4}$/),
      status: 'draft',
    });
    // «Nueva devolución» again opens the same draft.
    expect((await draft()).id).toBe(d.id);

    await send('post', `/api/supplier-returns/${d.id}/lines`, {
      inventoryId: screen,
      quantity: 2,
    });
    // The same part for the same reason adds up on its line.
    await send('post', `/api/supplier-returns/${d.id}/lines`, {
      inventoryId: screen,
    });
    const res = await send('post', `/api/supplier-returns/${d.id}/lines`, {
      inventoryId: battery,
      reason: 'defective',
      orderRef: 'XKQZ123',
    });
    expect(res.status).toBe(201);
    const body = res.body as Detail;
    expect(
      body.items.map((i) => [i.sku, i.quantity, i.unitCost, i.reason, i.stock]),
    ).toEqual([
      ['RET-1', 3, '12.5', 'unused', 5],
      ['RET-2', 1, '8', 'defective', 2],
    ]);
    expect(body).toMatchObject({ expected: '45.50', units: 4 });
    expect(await stockOf(screen)).toBe(5);

    // Quantity and cost can be corrected while it is a draft.
    const line = body.items.find((i) => i.sku === 'RET-2')!;
    const edited = await send(
      'patch',
      `/api/supplier-returns/${d.id}/lines/${line.id}`,
      { quantity: 2, unitCost: 7.5 },
    );
    expect((edited.body as Detail).expected).toBe('52.50');
  });

  it('sends it: the parts leave the stock all at once, and it can no longer change', async () => {
    const d = await draft();
    const [screenLine, batteryLine] = d.items;
    const screenId = (
      await t.db.query(`SELECT id FROM inventory WHERE sku = 'RET-1'`)
    )[0].id;
    const batteryId = (
      await t.db.query(`SELECT id FROM inventory WHERE sku = 'RET-2'`)
    )[0].id;

    // Not enough of one part: nothing moves.
    await send(
      'patch',
      `/api/supplier-returns/${d.id}/lines/${batteryLine.id}`,
      {
        quantity: 3,
      },
    );
    const short = await send('post', `/api/supplier-returns/${d.id}/send`);
    expect(short.status).toBe(400);
    expect(short.body.message).toMatch(/Pieza RET-2: hay 2, devuelves 3/);
    expect(await stockOf(screenId)).toBe(5);

    // A faulty part already fitted in a repair goes back without leaving the stock.
    await send(
      'patch',
      `/api/supplier-returns/${d.id}/lines/${batteryLine.id}`,
      {
        fromStock: false,
      },
    );
    const sent = await send('post', `/api/supplier-returns/${d.id}/send`, {
      trackingRef: 'RMA-889',
    });
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ status: 'sent', trackingRef: 'RMA-889' });
    expect(await stockOf(screenId)).toBe(2);
    expect(await stockOf(batteryId)).toBe(2);
    const moves = await t.db.query(
      `SELECT kind, quantity, "stockAfter", note FROM stock_movements WHERE "inventoryId" = $1 AND kind = 'return'`,
      [screenId],
    );
    expect(moves).toEqual([
      {
        kind: 'return',
        quantity: -3,
        stockAfter: 2,
        note: `Devolución ${d.code}`,
      },
    ]);

    const locked = await send(
      'patch',
      `/api/supplier-returns/${d.id}/lines/${screenLine.id}`,
      { quantity: 1 },
    );
    expect(locked.status).toBe(409);
    // A new draft for the same supplier starts empty.
    const next = await draft();
    expect(next.id).not.toBe(d.id);
    expect(next.items).toEqual([]);
  });

  it('records the credit note and shows what was lost, per supplier', async () => {
    const [sent] = (
      await send(
        'get',
        `/api/supplier-returns?status=sent&supplierId=${supplierId}`,
      )
    ).body.items as { id: string; expected: string }[];
    // Expected: 3 × 12,50 + 3 × 7,50 = 60,00.
    expect(sent.expected).toBe('60.00');
    let list = (await send('get', '/api/supplier-returns')).body;
    expect(list.balances).toEqual([
      expect.objectContaining({
        supplier: 'RPhone',
        pending: '60.00',
        pendingReturns: 1,
        lost: '0.00',
      }),
    ]);

    const credited = await send(
      'post',
      `/api/supplier-returns/${sent.id}/credit`,
      {
        amount: 52.5,
        ref: 'AB-2026-44',
        date: '2026-12-10',
      },
    );
    expect(credited.status).toBe(200);
    expect(credited.body).toMatchObject({
      status: 'credited',
      creditAmount: '52.50',
      creditRef: 'AB-2026-44',
      creditedOn: '2026-12-10',
      difference: '7.50',
    });
    list = (await send('get', '/api/supplier-returns')).body;
    expect(list.balances[0]).toMatchObject({
      pending: '0.00',
      pendingReturns: 0,
      lost: '7.50',
    });

    // With a credit note it cannot be reopened; taking it off allows it.
    expect(
      (await send('post', `/api/supplier-returns/${sent.id}/reopen`)).status,
    ).toBe(409);
    const undone = await send(
      'post',
      `/api/supplier-returns/${sent.id}/credit`,
      { amount: null },
    );
    expect(undone.body).toMatchObject({ status: 'sent', creditAmount: null });
  });

  it('reopens a sent return, putting its parts back in stock', async () => {
    const [sent] = (await send('get', '/api/supplier-returns?status=sent')).body
      .items as { id: string }[];
    // The supplier's other draft exists: reopening makes a second draft, allowed.
    const reopened = await send(
      'post',
      `/api/supplier-returns/${sent.id}/reopen`,
    );
    expect(reopened.status).toBe(200);
    expect(reopened.body.status).toBe('draft');
    const screenId = (
      await t.db.query(`SELECT id FROM inventory WHERE sku = 'RET-1'`)
    )[0].id;
    expect(await stockOf(screenId)).toBe(5);
    const audit = await t.db.query(
      `SELECT action FROM audit_events WHERE "entityId" = $1 ORDER BY "createdAt"`,
      [sent.id],
    );
    expect(audit.map((a: { action: string }) => a.action)).toEqual([
      'SUPPLIER_RETURN_SENT',
      'SUPPLIER_RETURN_CREDITED',
      'SUPPLIER_RETURN_CREDITED',
      'SUPPLIER_RETURN_REOPENED',
    ]);
    // A draft can be thrown away; a credit needs it sent first.
    expect(
      (
        await send('post', `/api/supplier-returns/${sent.id}/credit`, {
          amount: 1,
        })
      ).status,
    ).toBe(409);
    expect(
      (await send('delete', `/api/supplier-returns/${sent.id}`)).status,
    ).toBe(204);
  });

  it("is the administrator's only", async () => {
    const store = (
      await send('post', '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
      })
    ).body.id;
    await send('post', '/api/users', {
      username: 'villarcayo',
      fullName: 'Tienda Villarcayo',
      email: 'vc@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: store,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = 'vc@kenova.test'`,
    );
    const vc = await t.login('vc@kenova.test');
    expect((await send('get', '/api/supplier-returns', {}, vc)).status).toBe(
      403,
    );
  });
});
