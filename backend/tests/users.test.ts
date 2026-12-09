import { api, auth, closeDb, login, resetDb, userWithToken, createUser, PASSWORD, newPassword } from './helpers';
import { query } from '../src/config/database';

beforeEach(resetDb);
afterAll(closeDb);

const newUser = (role: string, email = `${role}-${Date.now()}-${Math.random()}@example.test`) => ({
  email, password: newPassword(), first_name: 'N', last_name: 'U', role,
});

describe('role hierarchy (SEC-06)', () => {
  it('an admin cannot create a super_admin (exploit from the audit)', async () => {
    const admin = await userWithToken('admin');
    const res = await api().post('/api/users').set(auth(admin.token)).send(newUser('super_admin'));
    expect(res.status).toBe(403);
  });

  it('an admin cannot reset a super_admin password (exploit from the audit)', async () => {
    const sa = await createUser('super_admin');
    const admin = await userWithToken('admin');
    const attempted = newPassword();
    const res = await api().post(`/api/users/${sa.id}/reset-password`).set(auth(admin.token)).send({ newPassword: attempted });
    expect(res.status).toBe(403);
    expect((await api().post('/api/auth/login').send({ email: sa.email, password: attempted })).status).toBe(401);
  });

  it('an admin cannot promote anyone (including themselves) or manage other admins', async () => {
    const admin = await userWithToken('admin');
    const other = await createUser('admin');
    const mgr = await createUser('manager');
    expect((await api().put(`/api/users/${admin.id}`).set(auth(admin.token)).send({ role: 'super_admin' })).status).toBe(409);
    expect((await api().put(`/api/users/${mgr.id}`).set(auth(admin.token)).send({ role: 'admin' })).status).toBe(403);
    expect((await api().put(`/api/users/${other.id}`).set(auth(admin.token)).send({ isActive: false })).status).toBe(403);
    expect((await api().delete(`/api/users/${other.id}`).set(auth(admin.token))).status).toBe(403);
  });

  it('an admin can manage managers', async () => {
    const admin = await userWithToken('admin');
    const created = await api().post('/api/users').set(auth(admin.token)).send(newUser('manager'));
    expect(created.status).toBe(201);
    const id = created.body.data.id;
    expect((await api().put(`/api/users/${id}`).set(auth(admin.token)).send({ firstName: 'Renamed' })).status).toBe(200);
    expect((await api().post(`/api/users/${id}/reset-password`).set(auth(admin.token)).send({ newPassword: newPassword() })).status).toBe(200);
  });

  it('managers cannot access user management at all', async () => {
    const m = await userWithToken('manager');
    expect((await api().get('/api/users').set(auth(m.token))).status).toBe(403);
  });

  it('the last active super_admin cannot be demoted, deactivated or deleted', async () => {
    const sa = await userWithToken('super_admin');
    const sa2 = await createUser('super_admin');
    // Two exist: demoting one is allowed.
    expect((await api().put(`/api/users/${sa2.id}`).set(auth(sa.token)).send({ role: 'admin' })).status).toBe(200);
    // Now only `sa` remains; bulk deactivate must be refused even via another super admin? `sa` cannot act on itself.
    expect((await api().post('/api/users/bulk').set(auth(sa.token)).send({ operation: 'deactivate', userIds: [sa.id] })).status).toBe(409);
    const sa3 = await userWithToken('super_admin');
    expect((await api().delete(`/api/users/${sa.id}`).set(auth(sa3.token))).status).toBe(200);
    // sa3 is now the only one; nobody else can remove it, and it cannot remove itself.
    expect((await api().delete(`/api/users/${sa3.id}`).set(auth(sa3.token))).status).toBe(409);
  });
});

describe('user updates (BUG-03) and deletion (BUG-12)', () => {
  it('updates name, e-mail and active flag', async () => {
    const sa = await userWithToken('super_admin');
    const m = await createUser('manager');
    const res = await api().put(`/api/users/${m.id}`).set(auth(sa.token)).send({ firstName: 'Ada', email: 'NEW@Example.test', isActive: false });
    expect(res.status).toBe(200);
    const row = (await query('SELECT first_name, email, is_active FROM users WHERE id = $1', [m.id])).rows[0];
    expect(row).toEqual({ first_name: 'Ada', email: 'new@example.test', is_active: false });
  });

  it('deletes a user who has activity history', async () => {
    const sa = await userWithToken('super_admin');
    const m = await createUser('manager');
    await login(m.email); // creates audit rows referencing the user
    await query(`INSERT INTO analytics_events (event_type, event_data, user_id) VALUES ('x', '{}', $1)`, [m.id]);
    expect((await api().delete(`/api/users/${m.id}`).set(auth(sa.token))).status).toBe(200);
  });

  it('an admin password reset forces the user to choose a new password', async () => {
    const sa = await userWithToken('super_admin');
    const m = await createUser('manager');
    const temporary = newPassword();
    await api().post(`/api/users/${m.id}/reset-password`).set(auth(sa.token)).send({ newPassword: temporary });
    const res = await api().post('/api/auth/login').send({ email: m.email, password: temporary });
    expect(res.body.data.mustChangePassword).toBe(true);
    expect((await api().post('/api/auth/login').send({ email: m.email, password: PASSWORD })).status).toBe(401);
  });
});
