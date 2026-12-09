import { api, auth, closeDb, createUser, login, PASSWORD, resetDb, newPassword } from './helpers';

const WRONG = newPassword(); // a well-formed password that is not the user's
import { query } from '../src/config/database';

beforeAll(resetDb);
afterAll(closeDb);

describe('login (SEC-03, SEC-12)', () => {
  it('returns the same generic error for unknown e-mail, wrong password and deactivated account', async () => {
    const active = await createUser('manager');
    const inactive = await createUser('manager', { active: false });
    const unknown = await api().post('/api/auth/login').send({ email: 'nobody@example.test', password: newPassword() });
    const wrong = await api().post('/api/auth/login').send({ email: active.email, password: WRONG });
    const deactivated = await api().post('/api/auth/login').send({ email: inactive.email, password: WRONG });
    const deactivatedRight = await api().post('/api/auth/login').send({ email: inactive.email, password: PASSWORD });
    for (const r of [unknown, wrong, deactivated, deactivatedRight]) {
      expect(r.status).toBe(401);
      expect(r.body.message).toBe('Invalid e-mail or password.');
    }
  });

  it('records failed and successful logins in the audit log without the password', async () => {
    const u = await createUser('manager');
    await api().post('/api/auth/login').send({ email: u.email, password: WRONG });
    await login(u.email);
    const rows = (await query(`SELECT action, outcome, details::text AS d FROM audit_log WHERE actor_label = $1 OR target_id = $2 ORDER BY id`, [u.email, u.id])).rows;
    expect(rows.map((r) => `${r.action}:${r.outcome}`)).toEqual(['auth.login:failure', 'auth.login:success']);
    expect(rows.map((r) => r.d).join(' ')).not.toContain(WRONG);
  });

  it('does not echo password values in validation errors (SEC-16)', async () => {
    const res = await api().post('/api/auth/login').send({ email: 'x', password: '' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/"value":""/);
    expect(res.body.error.details.find((d: any) => d.field === 'password')).not.toHaveProperty('value');
  });
});

describe('forced password change (SEC-03)', () => {
  it('limits flagged accounts to changing their password, then unlocks them', async () => {
    const u = await createUser('super_admin', { mustChange: true });
    const res = await api().post('/api/auth/login').send({ email: u.email, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.mustChangePassword).toBe(true);
    const t = res.body.data.token;
    const blocked = await api().get('/api/users').set(auth(t));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.details.reason).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await api().get('/api/auth/profile').set(auth(t))).status).toBe(200);
    const changed = await api().put('/api/auth/change-password').set(auth(t)).send({ currentPassword: PASSWORD, newPassword: newPassword() });
    expect(changed.status).toBe(200);
    expect((await api().get('/api/users').set(auth(changed.body.data.token))).status).toBe(200);
  });

  it('migration 0002 flags accounts that still use the published default password', async () => {
    const legacyHash = '$2a$10$cNEw0/kxqcbusRqYtDz.kueuCLM5NpR..pnV3E0Hs69GCFRA49G4C';
    const sql = require('fs').readFileSync(require('path').resolve(__dirname, '../src/db/migrations/0002_security_and_integrity.sql'), 'utf8');
    expect(sql).toContain(legacyHash);
    expect(sql).toMatch(/must_change_password = true/);
  });
});

describe('password policy (SEC-15)', () => {
  it.each([
    ['too short', 'Short-1'],
    ['common', 'password1234'],
    ['contains e-mail', 'policyuser-is-long-enough'],
    ['over 72 bytes', 'é'.repeat(40)],
  ])('rejects a %s password', async (_label, pw) => {
    const u = await createUser('manager', { email: 'policyuser@example.test' });
    const t = await login(u.email);
    const res = await api().put('/api/auth/change-password').set(auth(t)).send({ currentPassword: PASSWORD, newPassword: pw });
    expect(res.status).toBe(400);
    await query('DELETE FROM users WHERE id = $1', [u.id]);
  });
});

describe('rate limiting (SEC-13)', () => {
  it('limits repeated failed logins per account', async () => {
    jest.resetModules();
    process.env.LOGIN_RATE_LIMIT_MAX = '3';
    const { createApp } = require('../src/app');
    const request = require('supertest');
    const limited = createApp();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push((await request(limited).post('/api/auth/login').send({ email: 'victim@example.test', password: WRONG + i })).status);
    }
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses[4]).toBe(429);
    await require('../src/config/database').closePool();
    process.env.LOGIN_RATE_LIMIT_MAX = '1000';
  });
});
