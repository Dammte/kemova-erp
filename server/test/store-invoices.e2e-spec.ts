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

describe('Facturación visible para cada tienda aliada', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let md: string;
  let vcId: string;
  let mdId: string;
  let reportId: string;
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

  const makeStore = async (name: string, prefix: string, email: string) => {
    const id = (
      await send('post', sa, '/api/stores', { name, city: name, prefix })
    ).body.id as string;
    await send('patch', sa, `/api/stores/${id}`, {
      commissionType: 'fixed',
      commissionValue: 20,
      taxId: 'B09123456',
    });
    await send('post', sa, '/api/users', {
      username: name.toLowerCase(),
      fullName: `Tienda ${name}`,
      email,
      temporaryPassword: PASSWORD,
      storeId: id,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = $1`,
      [email],
    );
    return { id, cookie: await t.login(email) };
  };

  const finished = async (cookie: string, price: number) => {
    const clientId = (
      await send('post', cookie, '/api/clients', { firstName: 'Iker' })
    ).body.id as string;
    const id = (
      await send('post', cookie, '/api/service-orders', {
        clientId,
        totalPrice: price,
        amountPaid: price,
      })
    ).body.id as string;
    await send('patch', sa, `/api/service-orders/${id}`, {
      status: 'entregado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    await t.db.query(
      `UPDATE service_orders
          SET "finishedAt" = ($2 || '-15 12:00')::timestamp AT TIME ZONE 'Europe/Madrid'
        WHERE id = $1`,
      [id, month],
    );
    return id;
  };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    const a = await makeStore('Villarcayo', 'VC', 'vc@kenova.test');
    const b = await makeStore('Medina', 'MD', 'md@kenova.test');
    [vcId, vc] = [a.id, a.cookie];
    [mdId, md] = [b.id, b.cookie];

    const kept = await finished(vc, 119);
    const left = await finished(vc, 30);
    await finished(md, 80);
    const opened = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month,
    });
    reportId = opened.body.id;
    await send(
      'put',
      sa,
      `/api/invoice-reports/${reportId}/exclusions/${left}`,
      { reason: 'MOTIVO INTERNO' },
    );
    await send('post', sa, `/api/invoice-reports/${reportId}/ready`, {
      note: 'NOTA INTERNA',
    });
    expect(kept).toBeDefined();
  });
  afterAll(() => t.close());

  it('shows nothing until the invoice is registered in Odoo', async () => {
    const res = await get(vc, `/api/stores/${vcId}/invoices`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('shows the store its invoice, without internal data', async () => {
    await send('post', sa, `/api/invoice-reports/${reportId}/registered`, {
      odooRef: 'INV/2026/00012',
    });
    const res = await get(vc, `/api/stores/${vcId}/invoices`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({
      period: month,
      odooRef: 'INV/2026/00012',
      orders: 1,
      total: '99.00',
    });
    expect(res.body[0].lines).toHaveLength(1);
    expect(res.body[0].lines[0]).toMatchObject({
      price: '119.00',
      commissionAmount: '20.00',
      toKenova: '99.00',
    });
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/MOTIVO INTERNO|NOTA INTERNA|excluded|note/);
  });

  it('keeps stores apart: another store gets 404, the owner sees it', async () => {
    expect((await get(md, `/api/stores/${vcId}/invoices`)).status).toBe(404);
    const own = await get(md, `/api/stores/${mdId}/invoices`);
    expect(own.body).toEqual([]);
    const owner = await get(sa, `/api/stores/${vcId}/invoices`);
    expect(owner.status).toBe(200);
    expect(owner.body).toHaveLength(1);
  });

  it('does not invoice the workshop', async () => {
    const main = (await get(sa, '/api/stores')).body.find(
      (s: { isMain: boolean }) => s.isMain,
    );
    expect((await get(sa, `/api/stores/${main.id}/invoices`)).status).toBe(400);
  });
});
