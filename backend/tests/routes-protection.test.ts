import jwt from 'jsonwebtoken';
import { PUBLIC_ROUTES } from '../src/app';
import { api, app, auth, closeDb, createUser, login, resetDb } from './helpers';
import { query } from '../src/config/database';

/** Walks Express' router stack and returns "METHOD /full/path" for every registered route. */
function listRoutes(): { method: string; path: string }[] {
  const out: { method: string; path: string }[] = [];
  const walk = (stack: any[], prefix: string) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const m of Object.keys(layer.route.methods)) out.push({ method: m.toUpperCase(), path: prefix + layer.route.path });
      } else if (layer.name === 'router' && layer.handle.stack) {
        const src: string = layer.regexp.source; // e.g. ^\/api\/products\/?(?=\/|$)
        const mount = src.replace('^', '').replace('\\/?(?=\\/|$)', '').replace(/\\\//g, '/');
        walk(layer.handle.stack, prefix + mount);
      }
    }
  };
  walk((app as any)._router.stack, '');
  return out;
}

const UUID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const concrete = (path: string) =>
  path
    .replace(':filename', `${UUID}.png`)
    .replace(/:[a-zA-Z]+/g, UUID);

beforeAll(resetDb);
afterAll(closeDb);

describe('route protection (SEC-01, SEC-11)', () => {
  const routes = listRoutes();

  it('found the application routes', () => {
    expect(routes.length).toBeGreaterThan(40);
    expect(routes).toEqual(expect.arrayContaining([{ method: 'GET', path: '/api/orders/' }]));
  });

  it.each(listRoutes().filter((r) => !PUBLIC_ROUTES.includes(`${r.method} ${r.path.replace(/\/$/, '')}` as any)))(
    '$method $path requires authentication',
    async ({ method, path }) => {
      const res = await (api() as any)[method.toLowerCase()](concrete(path)).send({});
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    },
  );

  it('orders and customer data are not readable anonymously (verified exploit in the audit)', async () => {
    expect((await api().get('/api/orders')).status).toBe(401);
    expect((await api().get('/api/orders/stats/overview')).status).toBe(401);
    expect((await api().get('/api/products')).status).toBe(401);
  });

  it('health check stays public and reveals nothing sensitive', async () => {
    const res = await api().get('/api/health');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data)).toEqual(['status', 'timestamp']);
  });
});

describe('JWT handling (SEC-05, SEC-22)', () => {
  it('issues tokens that expire and are bound to issuer/audience', async () => {
    const u = await createUser('manager');
    const token = await login(u.email);
    const decoded = jwt.decode(token) as jwt.JwtPayload;
    expect(decoded.exp).toBeGreaterThan(decoded.iat!);
    expect(decoded.iss).toBe('schemackozo-ecommerce-manager');
    expect(decoded.aud).toBe('schemackozo-dashboard');
    expect(decoded.email).toBeUndefined();
  });

  it('rejects tokens signed with the old public placeholder secret', async () => {
    const u = await createUser('super_admin');
    const forged = jwt.sign({ id: u.id, role: 'super_admin', tv: 0 }, 'your_super_secret_jwt_key_here', { subject: u.id });
    expect((await api().get('/api/users').set(auth(forged))).status).toBe(401);
  });

  it('rejects expired tokens', async () => {
    const u = await createUser('manager');
    const expired = jwt.sign({ role: 'manager', tv: 0 }, process.env.JWT_SECRET!, {
      subject: u.id, expiresIn: -10, issuer: 'schemackozo-ecommerce-manager', audience: 'schemackozo-dashboard',
    });
    expect((await api().get('/api/products').set(auth(expired))).status).toBe(401);
  });

  it('rejects the "none" algorithm', async () => {
    const u = await createUser('manager');
    const none = jwt.sign({ role: 'manager', tv: 0 }, '', { algorithm: 'none', subject: u.id, issuer: 'schemackozo-ecommerce-manager', audience: 'schemackozo-dashboard' } as any);
    expect((await api().get('/api/products').set(auth(none))).status).toBe(401);
  });

  it('revokes existing sessions after a password change', async () => {
    const u = await createUser('manager');
    const t1 = await login(u.email);
    const t2 = await login(u.email);
    const res = await api().put('/api/auth/change-password').set(auth(t1)).send({ currentPassword: 'Correct-Horse-Battery-9', newPassword: 'Another-Long-Passphrase-42' });
    expect(res.status).toBe(200);
    expect((await api().get('/api/products').set(auth(t2))).status).toBe(401);
    expect((await api().get('/api/products').set(auth(res.body.data.token))).status).toBe(200);
  });

  it('revokes sessions of deactivated users immediately', async () => {
    const u = await createUser('manager');
    const t = await login(u.email);
    await query('UPDATE users SET is_active = false WHERE id = $1', [u.id]);
    expect((await api().get('/api/products').set(auth(t))).status).toBe(401);
  });

  it('logout ends the session server-side', async () => {
    const u = await createUser('manager');
    const t = await login(u.email);
    expect((await api().post('/api/auth/logout').set(auth(t))).status).toBe(200);
    expect((await api().get('/api/products').set(auth(t))).status).toBe(401);
  });
});
