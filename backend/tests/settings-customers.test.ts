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
    expect(Object.keys(b.body.data).sort()).toEqual([
      'country', 'currency', 'currencyDecimals', 'defaultLowStockThreshold', 'defaultTaxRate', 'language', 'siteName', 'taxLabel', 'taxMode', 'timezone',
    ]);
    expect(b.body.data).toMatchObject({ currency: 'XAF', currencyDecimals: 0, taxMode: 'none', defaultTaxRate: 0 });
  });
});

describe('store settings (Stage 7)', () => {
  const put = (body: object) => api().put('/api/settings').set(auth(admin)).send(body);

  it('stores the store identity, contact details, address and country', async () => {
    const res = await put({
      general: {
        legalName: 'Boutique Yaoundé SARL',
        contactPhone: '+237 6 99 00 00 00',
        address: { line1: 'Rue 1.234', city: 'Yaoundé', region: 'Centre' },
        country: 'CM',
      },
    });
    expect(res.status).toBe(200);
    const g = (await api().get('/api/settings').set(auth(admin))).body.data.general;
    expect(g).toMatchObject({ legalName: 'Boutique Yaoundé SARL', contactPhone: '+237 6 99 00 00 00', country: 'CM' });
    expect(g.address).toEqual({ line1: 'Rue 1.234', line2: '', city: 'Yaoundé', region: 'Centre', postalCode: '' });
  });

  it('accepts only real country and currency codes, and refuses 3-decimal currencies it cannot store', async () => {
    expect((await put({ general: { country: 'XX' } })).status).toBe(400);
    expect((await put({ general: { country: 'cm' } })).status).toBe(400);
    expect((await put({ general: { currency: 'ABC' } })).status).toBe(400);
    const kwd = await put({ general: { currency: 'KWD' } });
    expect(kwd.status).toBe(400);
    expect(JSON.stringify(kwd.body)).toMatch(/3 decimal places/);
    expect((await put({ general: { currency: 'XOF', country: 'SN' } })).status).toBe(200);
  });

  it('validates tax modes and rates', async () => {
    const noRates = await put({ tax: { mode: 'exclusive', rates: [] } });
    expect(noRates.status).toBe(400);
    expect(JSON.stringify(noRates.body)).toMatch(/Add at least one tax rate/);
    const twoDefaults = await put({ tax: { mode: 'exclusive', rates: [{ name: 'A', rate: 5, isDefault: true }, { name: 'B', rate: 10, isDefault: true }] } });
    expect(JSON.stringify(twoDefaults.body)).toMatch(/exactly one rate as the default/);
    expect((await put({ tax: { mode: 'exclusive', rates: [{ name: 'A', rate: 101, isDefault: true }] } })).status).toBe(400);
    expect((await put({ tax: { mode: 'exclusive', rates: [{ name: 'A', rate: 19.2501, isDefault: true }] } })).status).toBe(400);
    expect((await put({ tax: { mode: 'sometimes' } })).status).toBe(400);
    const ok = await put({ tax: { mode: 'inclusive', label: 'TVA', rates: [{ name: 'TVA 19.25 %', rate: 19.25, isDefault: true }, { name: 'Exonéré', rate: 0, isDefault: false }] } });
    expect(ok.status).toBe(200);
    const b = (await api().get('/api/settings/business').set(auth(manager))).body.data;
    expect(b).toMatchObject({ taxMode: 'inclusive', taxLabel: 'TVA', defaultTaxRate: 19.25 });
  });

  it('one invalid stored section does not reset the others', async () => {
    await put({ general: { siteName: 'Kept', currency: 'XAF' } });
    await query(`UPDATE app_settings SET value = '{"mode":"broken"}'::jsonb WHERE key = 'tax'`);
    await query(`INSERT INTO app_settings (key, value) VALUES ('tax', '{"mode":"broken"}'::jsonb) ON CONFLICT (key) DO NOTHING`);
    const s = (await api().get('/api/settings').set(auth(admin))).body.data;
    expect(s.general.siteName).toBe('Kept');
    expect(s.tax).toEqual({ mode: 'none', label: 'Tax', rates: [] });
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
    const a = (await query(`INSERT INTO customer_addresses (customer_id, first_name, last_name, address_line_1, city, postal_code, country) VALUES ($1, 'Jane', 'D', '1 Rue', 'Yaoundé', '000', 'CM') RETURNING id`, [c])).rows[0].id;
    await query(`INSERT INTO orders (order_number, customer_id, shipping_address_id, total, currency) VALUES ('O-9', $1, $2, 10, 'XAF')`, [c, a]);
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
