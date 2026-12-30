import { ORIGIN, TestContext, createTestApp } from './utils/harness';

/**
 * Fase 1.5 (2026-12-13): Kemova's costs (part cost, supplier reference, bench
 * time, margins) reach SUPER_ADMIN only. The check is on the real response of
 * every endpoint that can carry a rate, for both roles.
 */
const SECRET_REF = 'PT-SECRET-7731';
const SECRET_COST = '87.65';
const SECRET_MINUTES = 77;
const FORBIDDEN_KEYS = [
  'partCost',
  'partRef',
  'labourMinutes',
  'partsCost',
  'laborCost',
  'costPrice',
  'supplierCost',
  'labourPerHour',
  'partMarkupPct',
  'minMarginPct',
  'fixedCostPerRepair',
];

describe('Costs and margins are owner-only', () => {
  let t: TestContext;
  let sa: string;
  let store: string;
  let serviceId: string;
  let clientId: string;
  let orderId: string;
  let quoteId: string;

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

  /** Every private value or key found in a response body. */
  const leaks = (body: unknown): string[] => {
    const text = JSON.stringify(body);
    return [
      ...[SECRET_REF, SECRET_COST].filter((v) => text.includes(v)),
      ...FORBIDDEN_KEYS.filter((k) => text.includes(`"${k}":`)),
      // A store gets null here; only an object would be a leak.
      ...['margin', 'breakdown'].filter((k) => text.includes(`"${k}":{`)),
      ...(text.includes(`"labourMinutes":${SECRET_MINUTES}`)
        ? ['minutes']
        : []),
    ];
  };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    store = await t.login(t.storeAdmin.email);

    const brand = (await send('post', sa, '/api/brands', { name: 'Samsung' }))
      .body.id;
    const model = (
      await send('post', sa, '/api/models', {
        name: 'Galaxy A54',
        brandId: brand,
      })
    ).body.id;
    const part = (
      await send('post', sa, '/api/inventory', {
        sku: 'PANT-A54',
        name: 'Pantalla A54',
        stock: 2,
        costPrice: '41.50',
      })
    ).body.id;
    serviceId = (
      await send('post', sa, '/api/services', {
        name: 'Pantalla Galaxy A54',
        category: 'Pantalla',
        description: '',
        price: 99,
        available: true,
        modelId: model,
        quality: 'oled',
        inventoryId: part,
        labourMinutes: SECRET_MINUTES,
      })
    ).body.id;
    // The part reference and cost come in with the CSV import, not the API.
    await t.db.query(
      `UPDATE services SET "partRef" = $1, "partCost" = $2 WHERE id = $3`,
      [SECRET_REF, SECRET_COST, serviceId],
    );

    clientId = (await send('post', sa, '/api/clients', { firstName: 'Ana' }))
      .body.id;
    const order = await send('post', store, '/api/service-orders', {
      clientId,
      serviceIds: [serviceId],
    });
    expect(order.status).toBe(201);
    orderId = order.body.id;
    // A history entry with internal costs, as an old client could have written.
    await send('post', sa, '/api/service-history', {
      serviceOrderId: orderId,
      action: 'nota',
      description: 'Pieza cambiada',
      partsCost: 12.34,
      laborCost: 56.78,
    });
    const quote = await send('post', store, '/api/quotes', {
      clientId,
      serviceIds: [serviceId],
    });
    quoteId = quote.body?.id;
  });
  afterAll(() => t.close());

  describe('the partner store', () => {
    const readable = () => [
      '/api/services',
      '/api/services?available=true',
      '/api/services?category=Pantalla',
      `/api/services/${serviceId}`,
      '/api/services/name/Pantalla',
      '/api/services/rates?q=pantalla',
      '/api/services/rates/all',
      '/api/services/catalog',
      '/api/service-orders',
      '/api/service-orders/list',
      `/api/service-orders/${orderId}`,
      `/api/service-orders/client/${clientId}`,
      '/api/quotes',
      ...(quoteId ? [`/api/quotes/${quoteId}`] : []),
      '/api/search?q=ana',
      '/api/today',
    ];

    it('gets a catalogue it can use, without a single cost field', async () => {
      for (const url of readable()) {
        const res = await get(store, url);
        expect([url, res.status < 500]).toEqual([url, true]);
        expect([url, leaks(res.body)]).toEqual([url, []]);
      }
      // The commercial data is still there.
      const rate = (await get(store, `/api/services/${serviceId}`)).body;
      expect(rate).toMatchObject({
        name: 'Pantalla Galaxy A54',
        price: '99.00',
      });
      const rates = (await get(store, '/api/services/rates?q=a54')).body;
      expect(rates).toHaveLength(1);
      expect(rates[0]).toMatchObject({ price: '99.00', stock: null });
    });

    it('gets a closed list of commercial fields on the rate routes', async () => {
      const allowed = [
        'id',
        'name',
        'description',
        'price',
        'estimatedTime',
        'category',
        'available',
        'modelId',
        'quality',
        'qualityNote',
        'estimatedPrice',
        'createdAt',
        'updatedAt',
      ];
      for (const url of [
        '/api/services',
        `/api/services/${serviceId}`,
        '/api/services/name/Pantalla',
        '/api/services?category=Pantalla',
      ]) {
        const body = (await get(store, url)).body;
        for (const row of Array.isArray(body) ? body : [body]) {
          expect(Object.keys(row).filter((k) => !allowed.includes(k))).toEqual(
            [],
          );
        }
      }
    });

    it("does not receive the rate's costs inside its own order", async () => {
      const res = await get(store, `/api/service-orders/${orderId}`);
      expect(res.status).toBe(200);
      expect(res.body.services).toHaveLength(1);
      expect(res.body.services[0]).toMatchObject({
        id: serviceId,
        price: '99.00',
      });
      expect(res.body.services[0]).not.toHaveProperty('partCost');
      expect(res.body.services[0]).not.toHaveProperty('inventoryId');
      expect(res.body.serviceHistory).toBeDefined();
      expect(leaks(res.body)).toEqual([]);
    });

    it('does not receive costs from what it writes either', async () => {
      const res = await send('patch', store, `/api/service-orders/${orderId}`, {
        notes: 'Cliente avisado',
      });
      expect(res.status).toBe(200);
      expect(leaks(res.body)).toEqual([]);
    });

    it('cannot reach the owner-only endpoints', async () => {
      for (const url of [
        '/api/services/pricing',
        '/api/services/export',
        '/api/services/estimates',
        '/api/services/defaults',
        '/api/inventory',
        '/api/finance/summary',
      ]) {
        expect([url, (await get(store, url)).status]).toEqual([url, 403]);
      }
      for (const [method, url] of [
        ['patch', `/api/services/${serviceId}`],
        ['put', '/api/services/pricing'],
        ['post', '/api/services/import'],
      ] as const) {
        expect([url, (await send(method, store, url, {})).status]).toEqual([
          url,
          403,
        ]);
      }
    });

    it('is also protected by the global filter, whatever the query brings', async () => {
      // Even if a future query loaded a cost, it would be dropped on the way out.
      const { stripOwnerOnly } = await import(
        '../src/common/security/owner-only-fields.interceptor'
      );
      const body = { a: [{ partCost: '1', price: '2', b: { partRef: 'X' } }] };
      expect(stripOwnerOnly(body)).toEqual({ a: [{ price: '2', b: {} }] });
      expect(body.a[0]).toHaveProperty('partCost'); // the original is untouched
    });
  });

  describe('the owner', () => {
    it('keeps every cost on the rate endpoints', async () => {
      const one = (await get(sa, `/api/services/${serviceId}`)).body;
      expect(one).toMatchObject({
        partRef: SECRET_REF,
        partCost: SECRET_COST,
        labourMinutes: SECRET_MINUTES,
      });
      expect(one.inventoryId).toBeTruthy();
      for (const url of [
        '/api/services',
        '/api/services?available=true',
        '/api/services?category=Pantalla',
        '/api/services/name/Pantalla',
      ]) {
        const rows = (await get(sa, url)).body as { partCost?: string }[];
        expect([url, rows[0]?.partCost]).toEqual([url, SECRET_COST]);
      }
    });

    it('keeps margin, stock and the price breakdown in the price list', async () => {
      for (const url of [
        '/api/services/rates?q=a54',
        '/api/services/rates/all',
      ]) {
        const rows = (await get(sa, url)).body as {
          name: string;
          stock: unknown;
          margin: unknown;
          breakdown: unknown;
        }[];
        const rate = rows.find((r) => r.name === 'Pantalla Galaxy A54');
        expect(rate?.stock).toMatchObject({ units: 2 });
        expect(rate?.margin).not.toBeNull();
        expect(rate?.breakdown).toMatchObject({
          part: { from: 'inventario' },
          labour: { minutes: SECRET_MINUTES },
        });
      }
      const catalog = (await get(sa, '/api/services/catalog')).body as {
        name: string;
      }[];
      expect(
        catalog.find((r) => r.name === 'Pantalla Galaxy A54'),
      ).toMatchObject({
        labourMinutes: SECRET_MINUTES,
        part: { sku: 'PANT-A54' },
      });
    });

    it('still reads the pricing rule, the export and the inventory', async () => {
      expect((await get(sa, '/api/services/pricing')).status).toBe(200);
      const csv = await get(sa, '/api/services/export');
      expect(csv.status).toBe(200);
      expect(JSON.stringify(csv.body) + csv.text).toContain(SECRET_REF);
      expect((await get(sa, '/api/inventory')).status).toBe(200);
    });

    it('can still edit a rate and gets it back whole', async () => {
      const res = await send('patch', sa, `/api/services/${serviceId}`, {
        labourMinutes: 80,
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        labourMinutes: 80,
        partRef: SECRET_REF,
      });
      // The edit did not wipe the columns it never read.
      const [row] = await t.db.query(
        `SELECT "partRef", "partCost", "inventoryId" FROM services WHERE id = $1`,
        [serviceId],
      );
      expect(row.partRef).toBe(SECRET_REF);
      expect(row.inventoryId).toBeTruthy();
    });
  });

  it('a rate without a session reveals nothing', async () => {
    const res = await t.http().get(`/api/services/${serviceId}`);
    expect(res.status).toBe(401);
    expect(leaks(res.body)).toEqual([]);
  });
});
