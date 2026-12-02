import { SupplierCostsService } from '../src/suppliers/costs/supplier-costs.service';
import { PRESTASHOP_DEFAULTS } from '../src/suppliers/web/web-config';
import { SupplierWebService } from '../src/suppliers/web/supplier-web.service';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ORIGIN, TestContext, createTestApp } from './utils/harness';

const BASE = 'https://b2b.proveedor.test';
const login = readFileSync(
  join(__dirname, 'fixtures/prestashop/login.html'),
  'utf8',
);

/** What the fake shop lists for each search: [reference, price as shown, with VAT]. */
const SHOP: Record<string, [string, string][]> = {
  PT9001: [
    ['PT90012', '9,00 €'],
    ['PT9001', '21,50 €'],
  ],
  '3D001': [
    ['3D001', '1,25 €'],
    ['3D001', '2,00 €'],
  ],
  BT7: [['BT7', '12,10 €']],
};
/** The search results, marked up as rphoneb2b does (2026-12-02). */
const searchPage = (q: string) =>
  `<html><body><div class="products">${(SHOP[q] ?? [])
    .map(
      ([ref, price], i) => `<article class="product-miniature">
        <p class="pl_reference">Referencia: <span><strong>${ref}</strong></span></p>
        <h3 class="h3 product-title"><a href="${BASE}/p/${ref}-${i}.html">Producto ${ref}</a></h3>
        <span class="price">${price}</span></article>`,
    )
    .join('')}</div></body></html>`;

describe('Actualizar costes del proveedor', () => {
  let t: TestContext;
  let sa: string;
  let calls: { method: string; url: string }[];
  const parts: Record<string, string> = {};

  const send = (method: 'post' | 'patch', url: string, body: object = {}) =>
    t.http()[method](url).set('Cookie', sa).set('Origin', ORIGIN).send(body);
  const part = async (name: string) =>
    (
      await t.db.query(
        `SELECT "supplierRef", "supplierCost"::text AS cost, "supplierCostStatus" AS status,
                "supplierCostAt" IS NOT NULL AS read, "costPrice"::text AS "costPrice"
           FROM inventory WHERE id = $1`,
        [parts[name]],
      )
    )[0];

  const fetcher = async (url: string, init: RequestInit) => {
    const u = new URL(url);
    calls.push({ method: init.method!, url });
    const cookie = (init.headers as Record<string, string>).Cookie ?? '';
    if (u.pathname === '/iniciar-sesion' && init.method === 'POST') {
      return new Response(null, {
        status: 302,
        headers: { location: '/historial-compra', 'set-cookie': 'PS=in' },
      });
    }
    if (cookie !== 'PS=in') return new Response(login);
    if (u.pathname === '/historial-compra')
      return new Response('<html><body>Historial</body></html>');
    if (u.pathname === '/jolisearch')
      return new Response(searchPage(u.searchParams.get('s')!.toUpperCase()));
    return new Response('no', { status: 404 });
  };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    const id = (await send('post', '/api/suppliers', { name: 'Delta' })).body
      .id;
    await t
      .http()
      .put(`/api/suppliers/${id}/connection`)
      .set('Cookie', sa)
      .set('Origin', ORIGIN)
      .send({ ...PRESTASHOP_DEFAULTS, baseUrl: `${BASE}/` });
    await t
      .http()
      .put(`/api/suppliers/${id}/credentials`)
      .set('Cookie', sa)
      .set('Origin', ORIGIN)
      .send({ username: 'compras@kemova.test', password: 'S3creta!' });

    const create = async (
      key: string,
      body: { provider: string; supplierRef?: string },
    ) => {
      const res = await send('post', '/api/inventory', {
        sku: `C-${key}`,
        name: `Pieza ${key}`,
        costPrice: '5',
        ...body,
      });
      expect(res.status).toBe(201);
      parts[key] = res.body.id;
    };
    await create('ok', { provider: 'Delta', supplierRef: 'pt9001' });
    await create('shared', { provider: 'Delta', supplierRef: '3D001' });
    await create('missing', { provider: 'Delta', supplierRef: 'ZZ404' });
    await create('other', { provider: 'Otro', supplierRef: 'PT9001' });
    await create('invoiced', { provider: 'delta ' });
    // Its reference comes from a purchase invoice of that supplier.
    const [{ id: invoice }] = await t.db.query(
      `INSERT INTO purchase_invoices (provider, "providerKey") VALUES ('Delta', 'delta') RETURNING id`,
    );
    await t.db.query(
      `INSERT INTO purchase_invoice_lines ("invoiceId", "inventoryId", ref, "refKey", description, quantity, "unitCost", "stockBefore")
       VALUES ($1, $2, 'BT7', 'bt7', 'Batería', 1, 10, 0)`,
      [invoice, parts.invoiced],
    );
  });
  afterAll(() => t.close());

  beforeEach(() => {
    calls = [];
    t.app.get(SupplierWebService).sessionOptions = {
      fetcher,
      resolver: async () => ['203.0.113.10'],
    };
  });

  it('reads today’s price of each part at its supplier, without VAT, only reading', async () => {
    const before = await t.http().get('/api/supplier-costs').set('Cookie', sa);
    expect(before.body).toEqual({ running: false, run: null, parts: 4 });

    const res = await send('post', '/api/supplier-costs');
    expect(res.status).toBe(202);
    expect(res.body.trigger).toBe('manual');
    await t.app.get(SupplierCostsService).idle();

    expect(await part('ok')).toMatchObject({
      cost: '17.7686',
      status: 'OK',
      read: true,
      // The average cost of the purchases stays as it was.
      costPrice: '5.0000',
    });
    expect(await part('shared')).toMatchObject({
      cost: null,
      status: 'AMBIGUA',
    });
    expect(await part('missing')).toMatchObject({
      cost: null,
      status: 'NO_ENCONTRADA',
    });
    expect(await part('invoiced')).toMatchObject({
      supplierRef: 'BT7',
      cost: '10.0000',
      status: 'OK',
    });
    // Another supplier's part is not looked up at Delta.
    expect(await part('other')).toMatchObject({ status: null, read: false });

    const status = await t.http().get('/api/supplier-costs').set('Cookie', sa);
    expect(status.body).toMatchObject({
      running: false,
      parts: 5,
      run: {
        trigger: 'manual',
        checked: 4,
        changed: 2,
        notFound: 1,
        ambiguous: 1,
        noPrice: 0,
        left: 0,
        problems: [],
      },
    });
    expect(status.body.run.finishedAt).not.toBeNull();
    expect(calls.filter((c) => c.method !== 'GET').map((c) => c.url)).toEqual([
      `${BASE}/iniciar-sesion?back=history`,
    ]);
    const [audit] = await t.db.query(
      `SELECT metadata FROM audit_events WHERE action = 'SUPPLIER_COSTS_UPDATED'`,
    );
    expect(audit.metadata).toMatchObject({ trigger: 'manual', checked: 4 });
  });

  it('forgets the price read when the reference changes', async () => {
    const res = await send('patch', `/api/inventory/${parts.ok}`, {
      supplierRef: 'PT9002',
    });
    expect(res.status).toBe(200);
    expect(await part('ok')).toMatchObject({
      supplierRef: 'PT9002',
      cost: null,
      status: null,
      read: false,
    });
  });

  it('says why a supplier could not be read, and keeps its parts for the next run', async () => {
    t.app.get(SupplierWebService).sessionOptions = {
      fetcher: async () => new Response(login),
      resolver: async () => ['203.0.113.10'],
    };
    await send('post', '/api/supplier-costs');
    await t.app.get(SupplierCostsService).idle();
    const status = await t.http().get('/api/supplier-costs').set('Cookie', sa);
    expect(status.body.run).toMatchObject({ checked: 0, left: 4 });
    expect(status.body.run.problems[0]).toMatch(/^Delta: /);
  });

  it('is only for the administrator', async () => {
    const store = await t.login(t.storeAdmin.email);
    expect(
      (await t.http().get('/api/supplier-costs').set('Cookie', store)).status,
    ).toBe(403);
    expect(
      (
        await t
          .http()
          .post('/api/supplier-costs')
          .set('Cookie', store)
          .set('Origin', ORIGIN)
      ).status,
    ).toBe(403);
  });
});
