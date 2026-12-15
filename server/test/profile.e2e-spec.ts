import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/** Daniel, 2026-12-15: every account manages its own name, email and password. */
describe('Mi cuenta', () => {
  let t: TestContext;
  let cookie: string;
  const patch = (body: object) =>
    t
      .http()
      .patch('/api/auth/me')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .send(body);

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.login('tienda@kenova.test');
  });
  afterAll(() => t.close());

  it('changes the name without asking for the password', async () => {
    const res = await patch({ fullName: 'ana rojo' });
    expect(res.status).toBe(200);
    expect(res.body.fullName).toBe('Ana Rojo');
    const me = await t.http().get('/api/auth/me').set('Cookie', cookie);
    expect(me.body.user.fullName).toBe('Ana Rojo');
  });

  it('asks for the current password to change the email, and keeps it unique', async () => {
    expect((await patch({ email: 'nuevo@kenova.test' })).status).toBe(401);
    expect(
      (await patch({ email: 'nuevo@kenova.test', currentPassword: 'mal' }))
        .status,
    ).toBe(401);
    expect(
      (await patch({ email: t.superAdmin.email, currentPassword: PASSWORD }))
        .status,
    ).toBe(409);
    const ok = await patch({
      email: 'Nuevo@Kenova.test',
      currentPassword: PASSWORD,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.email).toBe('nuevo@kenova.test');
  });

  it('needs a session', async () => {
    const res = await t
      .http()
      .patch('/api/auth/me')
      .set('Origin', ORIGIN)
      .send({ fullName: 'Ana Rojo' });
    expect(res.status).toBe(401);
  });
});
