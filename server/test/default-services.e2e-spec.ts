import { ORIGIN, TestContext, createTestApp } from './utils/harness';
import { DEFAULT_SERVICES } from '../src/services/default-services';

interface Row {
  name: string;
  category: string | null;
  price: string;
  available: boolean;
  labourMinutes: number | null;
  model: object | null;
}

describe('Default services («Añadir servicios básicos»)', () => {
  let t: TestContext;
  let sa: string;
  let store: string;

  const post = (cookie: string, url: string, body: object = {}) =>
    t.http().post(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
  const get = (cookie: string, url: string) =>
    t.http().get(url).set('Cookie', cookie);

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    store = await t.login(t.storeAdmin.email);
    // A general screen rate the owner already has: it is not duplicated.
    await post(sa, '/api/services', {
      name: 'Pantalla general',
      description: '',
      category: 'pantalla',
      price: 89,
    });
  });

  afterAll(async () => {
    await t.close();
  });

  it('is for the owner only', async () => {
    expect((await get(store, '/api/services/defaults')).status).toBe(403);
    expect((await post(store, '/api/services/defaults')).status).toBe(403);
  });

  it('adds only the missing ones, without a price and not available', async () => {
    const before = (await get(sa, '/api/services/defaults')).body as {
      missing: number;
      total: number;
    };
    expect(before.total).toBe(DEFAULT_SERVICES.length);
    // «Revisión» (Diagnóstico, from boot) and the screen rate are there.
    expect(before.missing).toBe(DEFAULT_SERVICES.length - 2);

    const res = await post(sa, '/api/services/defaults');
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ created: before.missing });

    const rows = (await get(sa, '/api/services/catalog')).body as Row[];
    const battery = rows.find((r) => r.name === 'Cambio de batería');
    expect(battery).toMatchObject({
      category: 'Batería',
      available: false,
      labourMinutes: 30,
      model: null,
    });
    expect(Number(battery?.price)).toBe(0);
    expect(
      rows.filter((r) => r.category?.toLowerCase() === 'pantalla'),
    ).toHaveLength(1);
  });

  it('a second time adds nothing, and none reaches the price list', async () => {
    expect((await post(sa, '/api/services/defaults')).body).toEqual({
      created: 0,
    });
    expect((await get(sa, '/api/services/defaults')).body.missing).toBe(0);
    const rates = (await get(sa, '/api/services/rates?q=bateria'))
      .body as Row[];
    expect(rates).toHaveLength(0);
  });
});
