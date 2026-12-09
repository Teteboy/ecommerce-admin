import { api, auth, closeDb, createProduct, resetDb, userWithToken } from './helpers';
import { query } from '../src/config/database';

let admin: string;
let manager: string;
beforeEach(async () => {
  await resetDb();
  admin = (await userWithToken('admin')).token;
  manager = (await userWithToken('manager')).token;
});
afterAll(closeDb);

describe('settings persistence (BUG-14)', () => {
  it('stores and returns settings (was a stub that discarded them)', async () => {
    const put = await api().put('/api/settings').set(auth(admin)).send({ general: { siteName: 'Boutique Yaoundé', currency: 'XAF', timezone: 'Africa/Douala', language: 'fr' } });
    expect(put.status).toBe(200);
    const got = await api().get('/api/settings').set(auth(admin));
    expect(got.body.data.general).toMatchObject({ siteName: 'Boutique Yaoundé', currency: 'XAF', timezone: 'Africa/Douala', language: 'fr' });
  });

  it('validates values and rejects unknown keys', async () => {
    expect((await api().put('/api/settings').set(auth(admin)).send({ general: { currency: 'euro' } })).status).toBe(400);
    expect((await api().put('/api/settings').set(auth(admin)).send({ general: { timezone: 'Mars/Olympus' } })).status).toBe(400);
    expect((await api().put('/api/settings').set(auth(admin)).send({ security: { maxLoginAttempts: 1 } })).status).toBe(400);
  });

  it('does not pretend to run backups or clear caches', async () => {
    expect((await api().post('/api/settings/backup').set(auth(admin))).status).toBe(501);
    expect((await api().post('/api/settings/cache/clear').set(auth(admin))).status).toBe(501);
  });

  it('is restricted to administrators, except the display subset', async () => {
    expect((await api().get('/api/settings').set(auth(manager))).status).toBe(403);
    await api().put('/api/settings').set(auth(admin)).send({ general: { currency: 'XAF' } });
    const b = await api().get('/api/settings/business').set(auth(manager));
    expect(b.status).toBe(200);
    expect(Object.keys(b.body.data).sort()).toEqual(['currency', 'defaultTaxRate', 'language', 'siteName', 'taxLabel', 'timezone']);
    expect(b.body.data.currency).toBe('XAF');
  });
});

describe('customers (BUG-11, DB-03)', () => {
  it('lists customers with and without a search term', async () => {
    await query(`INSERT INTO customers (email, first_name) VALUES ('a@example.test', 'Alice'), ('b@example.test', 'Bob')`);
    const all = await api().get('/api/customers').set(auth(manager));
    expect(all.status).toBe(200);
    expect(all.body.data.pagination.total).toBe(2);
    const one = await api().get('/api/customers?search=alice').set(auth(manager));
    expect(one.body.data.customers.map((c: any) => c.email)).toEqual(['a@example.test']);
    expect(one.body.data.pagination.total).toBe(1);
  });

  it('anonymises a customer with orders instead of failing', async () => {
    const c = (await query(`INSERT INTO customers (email, first_name, phone) VALUES ('jane@example.test', 'Jane', '+237600000000') RETURNING id`)).rows[0].id;
    const a = (await query(`INSERT INTO customer_addresses (customer_id, first_name, last_name, address_line_1, city, postal_code) VALUES ($1, 'Jane', 'D', '1 Rue', 'Yaoundé', '000') RETURNING id`, [c])).rows[0].id;
    await query(`INSERT INTO orders (order_number, customer_id, shipping_address_id, total) VALUES ('O-9', $1, $2, 10)`, [c, a]);
    const res = await api().delete(`/api/customers/${c}`).set(auth(manager));
    expect(res.status).toBe(200);
    expect(res.body.data.anonymised).toBe(true);
    const row = (await query('SELECT email, first_name, phone FROM customers WHERE id = $1', [c])).rows[0];
    expect(row.first_name).toBeNull();
    expect(row.phone).toBeNull();
    expect(row.email).not.toContain('jane');
    expect((await query('SELECT COUNT(*)::int n FROM orders')).rows[0].n).toBe(1);
  });

  it('computes order count and spend from orders, and supports PATCH and purchase history', async () => {
    const c = (await query(`INSERT INTO customers (email) VALUES ('k@example.test') RETURNING id`)).rows[0].id;
    await query(`INSERT INTO orders (order_number, customer_id, total, status, payment_status, currency) VALUES ('A', $1, 100, 'delivered', 'paid', 'USD'), ('B', $1, 50, 'cancelled', 'paid', 'USD')`, [c]);
    const detail = await api().get(`/api/customers/${c}`).set(auth(manager));
    expect(detail.body.data.total_orders).toBe(1);
    expect(detail.body.data.total_spent).toBe('100.00');
    expect((await api().patch(`/api/customers/${c}`).set(auth(manager)).send({ firstName: 'K' })).status).toBe(200);
    const history = await api().get(`/api/customers/${c}/orders`).set(auth(manager));
    expect(history.body.data.orders).toHaveLength(2);
  });
});

describe('error responses (SEC-17)', () => {
  it('never include stack traces or SQL details', async () => {
    const p = await createProduct();
    // Force a database error path through an impossible value.
    const res = await api().patch(`/api/products/${p}`).set(auth(manager)).send({ price: -1 });
    expect(res.status).toBe(400);
    const body = JSON.stringify(res.body);
    expect(body).not.toMatch(/stack|node_modules|pg-pool|SELECT|UPDATE/i);
    expect(res.body.meta.requestId).toBeTruthy();
  });

  it('rejects oversized JSON bodies (SEC-21)', async () => {
    const res = await api().post('/api/customers').set(auth(manager)).send({ email: 'a@b.test', company: 'x'.repeat(200_000) });
    expect(res.status).toBe(413);
  });
});
