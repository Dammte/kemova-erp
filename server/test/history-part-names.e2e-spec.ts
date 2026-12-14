import { ORIGIN, TestContext, createTestApp } from './utils/harness';

const SECRET = 'SECRETSKU-9931';

describe('The order history shows a store the type of part, not the supplier name', () => {
  let t: TestContext;
  let sa: string;
  let store: string;
  let orderId: string;
  let clientId: string;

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
  const get = (cookie: string, url: string) =>
    t.http().get(url).set('Cookie', cookie);

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    store = await t.login(t.storeAdmin.email);
    const part = (
      await send('post', sa, '/api/inventory', {
        sku: 'PANT-X',
        name: `Pantalla Samsung A54 OLED negro ${SECRET}`,
        stock: 3,
        costPrice: '30',
      })
    ).body.id;
    clientId = (await send('post', sa, '/api/clients', { firstName: 'Ana' }))
      .body.id;
    orderId = (await send('post', store, '/api/service-orders', { clientId }))
      .body.id;
    const used = await send(
      'post',
      sa,
      `/api/service-orders/${orderId}/consume-parts`,
      { parts: [{ inventoryId: part, quantity: 1 }] },
    );
    expect(used.status).toBe(200);
    // «Pieza recibida» entry, as a part order or a purchase invoice writes it.
    await t.db.query(
      `INSERT INTO service_history ("serviceOrderId", action, description)
       VALUES ($1, 'pieza_recibida', $2)`,
      [orderId, `Pieza recibida: Batería ${SECRET} (2) · Factura 123`],
    );
  });
  afterAll(() => t.close());

  const entries = (body: unknown): { action: string; description: string }[] =>
    JSON.parse(JSON.stringify(body));

  it('hides the article name on every route that returns the history', async () => {
    for (const url of [
      `/api/service-orders/${orderId}`,
      '/api/service-orders',
      `/api/service-orders/client/${clientId}`,
      `/api/service-history/order/${orderId}`,
    ]) {
      const res = await get(store, url);
      expect([url, res.status]).toEqual([url, 200]);
      expect([url, JSON.stringify(res.body).includes(SECRET)]).toEqual([
        url,
        false,
      ]);
    }
  });

  it('says only the type of part', async () => {
    const order = (await get(store, `/api/service-orders/${orderId}`)).body;
    const texts = entries(order.serviceHistory).map((e) => e.description);
    expect(texts).toContain('Repuesto utilizado: Pantalla');
    expect(texts).toContain('Pieza recibida: Batería');
  });

  it('shows the owner the whole text', async () => {
    const order = (await get(sa, `/api/service-orders/${orderId}`)).body;
    const texts = entries(order.serviceHistory).map((e) => e.description);
    expect(texts.some((d) => d.includes(SECRET))).toBe(true);
    const own = (await get(sa, `/api/service-history/order/${orderId}`)).body;
    expect(JSON.stringify(own)).toContain(SECRET);
  });

  it('does not change what is stored', async () => {
    const [row] = await t.db.query(
      `SELECT description FROM service_history
        WHERE "serviceOrderId" = $1 AND action = 'piezas_usadas'`,
      [orderId],
    );
    expect(row.description).toContain(SECRET);
  });
});
