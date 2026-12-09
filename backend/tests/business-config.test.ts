/**
 * Stage 7: categories, prices that fit the store currency, settings defaults used by products,
 * the AI API additions, and migration 0004 on legacy data.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { api, auth, closeDb, createProduct, resetDb, setSettings, userWithToken } from './helpers';
import { query } from '../src/config/database';
import { computeTax } from '../src/services/orderService';
import { currencyDecimals, storeCurrencyProblem, toMinor, fromMinor } from '../src/lib/currency';
import { slugify } from '../src/services/categoryService';

let admin: string;
let manager: string;
beforeEach(async () => {
  await resetDb();
  admin = (await userWithToken('admin')).token;
  manager = (await userWithToken('manager')).token;
});
afterAll(closeDb);

describe('currency rules', () => {
  it('uses the decimal places of each currency', () => {
    expect([currencyDecimals('XAF'), currencyDecimals('XOF'), currencyDecimals('EUR'), currencyDecimals('USD')]).toEqual([0, 0, 2, 2]);
    expect(toMinor('4500', 'XAF')).toBe(4500);
    expect(toMinor('12.34', 'EUR')).toBe(1234);
    expect(fromMinor(2599, 'XAF')).toBe('2599');
    expect(fromMinor(192, 'EUR')).toBe('1.92');
  });
  it('accepts store currencies it can store exactly', () => {
    expect(storeCurrencyProblem('XAF')).toBeNull();
    expect(storeCurrencyProblem('KWD')).toMatch(/3 decimal places/);
    expect(storeCurrencyProblem('XYZ')).toMatch(/not an ISO 4217/);
  });
  it('computes tax for each mode in minor units', () => {
    expect(computeTax(13500, 'exclusive', 19.25)).toEqual({ tax: 2599, total: 16099 });
    expect(computeTax(1191, 'inclusive', 19.25)).toEqual({ tax: 192, total: 1191 });
    expect(computeTax(1000, 'none', 20)).toEqual({ tax: 0, total: 1000 });
    expect(computeTax(1000, 'exclusive', 0)).toEqual({ tax: 0, total: 1000 });
  });
});

describe('product prices and defaults follow the store settings', () => {
  it('refuses prices with more decimals than the currency allows, with a clear message', async () => {
    await setSettings('general', { currency: 'XAF' });
    const res = await api().post('/api/products').set(auth(manager)).send({ name: 'Rice', sku: 'R-1', price: 1500.5 });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ field: 'price', message: 'XAF amounts are whole numbers (no decimals).' }]);
    expect((await api().post('/api/products').set(auth(manager)).send({ name: 'Rice', sku: 'R-1', price: 1500 })).status).toBe(201);
    const id = (await query(`SELECT id FROM products WHERE sku = 'R-1'`)).rows[0].id;
    expect((await api().put(`/api/products/${id}`).set(auth(manager)).send({ costPrice: 999.99 })).status).toBe(400);
  });

  it('accepts cents in EUR', async () => {
    await setSettings('general', { currency: 'EUR' });
    expect((await api().post('/api/products').set(auth(manager)).send({ name: 'Rice', sku: 'R-2', price: 12.5 })).status).toBe(201);
  });

  it('new products take the store default low-stock threshold', async () => {
    await setSettings('inventory', { defaultLowStockThreshold: 3 });
    const res = await api().post('/api/products').set(auth(manager)).send({ name: 'Oil', sku: 'O-1', price: 10 });
    expect(res.body.data.low_stock_threshold).toBe(3);
    const own = await api().post('/api/products').set(auth(manager)).send({ name: 'Oil 2', sku: 'O-2', price: 10, lowStockThreshold: 25 });
    expect(own.body.data.low_stock_threshold).toBe(25);
  });
});

describe('categories', () => {
  const create = (token: string, body: object) => api().post('/api/categories').set(auth(token)).send(body);

  it('managers create, rename, nest and list categories; slugs are generated', async () => {
    const food = await create(manager, { name: 'Épicerie fine', description: 'Food' });
    expect(food.status).toBe(201);
    expect(food.body.data).toMatchObject({ name: 'Épicerie fine', slug: 'epicerie-fine', parentId: null, isActive: true, productCount: 0 });
    const rice = await create(manager, { name: 'Rice', parentId: food.body.data.id });
    expect(rice.body.data.parentId).toBe(food.body.data.id);
    const renamed = await api().put(`/api/categories/${rice.body.data.id}`).set(auth(manager)).send({ name: 'Rice & grains' });
    expect(renamed.body.data).toMatchObject({ name: 'Rice & grains', slug: 'rice-grains' });
    const list = await api().get('/api/categories').set(auth(manager));
    expect(list.status).toBe(200);
    expect(list.body.data.map((c: { name: string }) => c.name)).toEqual(['Épicerie fine', 'Rice & grains']);
    expect(list.body.data[0].childCount).toBe(1);
  });

  it('requires a signed-in user', async () => {
    expect((await api().post('/api/categories').send({ name: 'X' })).status).toBe(401);
    expect((await api().get('/api/categories')).status).toBe(401);
  });

  it('refuses duplicate names at the same level, but allows them under different parents', async () => {
    const a = (await create(manager, { name: 'Shoes' })).body.data.id;
    const b = (await create(manager, { name: 'Bags' })).body.data.id;
    expect((await create(manager, { name: 'shoes' })).status).toBe(409);
    expect((await create(manager, { name: 'Leather', parentId: a })).status).toBe(201);
    const second = await create(manager, { name: 'Leather', parentId: b });
    expect(second.status).toBe(201);
    expect(second.body.data.slug).toBe('leather-2');
  });

  it('prevents cycles and nesting deeper than 3 levels', async () => {
    const l1 = (await create(manager, { name: 'L1' })).body.data.id;
    const l2 = (await create(manager, { name: 'L2', parentId: l1 })).body.data.id;
    const l3 = (await create(manager, { name: 'L3', parentId: l2 })).body.data.id;
    expect((await create(manager, { name: 'L4', parentId: l3 })).status).toBe(400);
    const cycle = await api().put(`/api/categories/${l1}`).set(auth(manager)).send({ parentId: l3 });
    expect(cycle.status).toBe(400);
    expect(cycle.body.error.message).toMatch(/inside one of its own sub-categories/);
    expect((await api().put(`/api/categories/${l1}`).set(auth(manager)).send({ parentId: l1 })).status).toBe(400);
    const other = (await create(manager, { name: 'Other' })).body.data.id;
    // Moving L2 (with its child L3) under Other gives depth 3: allowed. Under L3's level it would be 4.
    expect((await api().put(`/api/categories/${l2}`).set(auth(manager)).send({ parentId: other })).status).toBe(200);
  });

  it('will not delete a category in use; deactivated categories leave the default list', async () => {
    const cat = (await create(manager, { name: 'Drinks' })).body.data.id;
    const p = await api().post('/api/products').set(auth(manager)).send({ name: 'Juice', sku: 'J-1', price: 5, categoryIds: [cat] });
    expect(p.status).toBe(201);
    const del = await api().delete(`/api/categories/${cat}`).set(auth(manager));
    expect(del.status).toBe(409);
    expect(del.body.error.message).toMatch(/used by 1 product/);
    await api().put(`/api/categories/${cat}`).set(auth(manager)).send({ isActive: false });
    expect((await api().get('/api/categories').set(auth(manager))).body.data).toEqual([]);
    expect((await api().get('/api/categories?includeInactive=true').set(auth(manager))).body.data).toHaveLength(1);
    await api().put(`/api/products/${p.body.data.id}`).set(auth(manager)).send({ categoryIds: [] });
    expect((await api().delete(`/api/categories/${cat}`).set(auth(manager))).status).toBe(200);
    const audit = (await query(`SELECT action FROM audit_log WHERE target_type = 'category' ORDER BY id`)).rows.map((r) => r.action);
    expect(audit).toEqual(['category.created', 'category.updated', 'category.deleted']);
  });

  it('slugify handles accents and symbols', () => {
    expect(slugify('Téléphones & Accessoires')).toBe('telephones-accessoires');
    expect(slugify('***')).toBe('category');
  });
});

describe('AI API additions', () => {
  async function key(scopes: string[]) {
    const res = await api().post('/api/ai-keys').set(auth(admin)).send({ name: `k-${crypto.randomUUID()}`, scopes });
    return res.body.data.key as string;
  }

  it('status reports what an agent needs about the store', async () => {
    await setSettings('general', { currency: 'XAF', country: 'CM', language: 'fr', timezone: 'Africa/Douala' });
    await setSettings('tax', { mode: 'inclusive', label: 'TVA', rates: [{ name: 'TVA', rate: 19.25, isDefault: true }] });
    const res = await api().get('/api/v1/ai/status').set('Authorization', `Bearer ${await key(['products:read'])}`);
    expect(res.body.data.store).toEqual({
      currency: 'XAF', currencyDecimals: 0, timezone: 'Africa/Douala', country: 'CM', language: 'fr',
      tax: { mode: 'inclusive', label: 'TVA', defaultRatePercent: 19.25 },
    });
  });

  it('lists active categories for products:read keys', async () => {
    const cat = (await api().post('/api/categories').set(auth(manager)).send({ name: 'Rice' })).body.data.id;
    await api().post('/api/categories').set(auth(manager)).send({ name: 'Hidden', isActive: false });
    const res = await api().get('/api/v1/ai/categories').set('Authorization', `Bearer ${await key(['products:read'])}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{ id: cat, name: 'Rice', slug: 'rice', parentId: null, description: null, productCount: 0 }]);
    const denied = await api().get('/api/v1/ai/categories').set('Authorization', `Bearer ${await key(['orders:read'])}`);
    expect(denied.status).toBe(403);
  });

  it('order details show the tax rate applied', async () => {
    await setSettings('general', { currency: 'EUR' });
    await setSettings('tax', { mode: 'exclusive', label: 'VAT', rates: [{ name: 'VAT', rate: 20, isDefault: true }] });
    const p = await createProduct({ price: 10, stock: 5 });
    const order = await api().post('/api/orders').set(auth(manager)).send({ items: [{ productId: p, quantity: 1 }] });
    const res = await api().get(`/api/v1/ai/orders/${order.body.data.orderNumber}`).set('Authorization', `Bearer ${await key(['orders:read'])}`);
    expect(res.body.data).toMatchObject({ subtotal: 10, tax: 2, total: 12, taxRate: 20, pricesIncludeTax: false });
  });
});

describe('migration 0004 on legacy data', () => {
  const SQL = fs.readFileSync(path.join(__dirname, '..', 'src', 'db', 'migrations', '0004_business_configuration.sql'), 'utf8');

  it('moves a legacy tax rate to the new tax settings and keeps it applied', async () => {
    await query(`INSERT INTO app_settings (key, value) VALUES ('orders', '{"defaultTaxRate": 19.25, "taxLabel": "TVA"}'::jsonb)`);
    await query(SQL);
    const rows = (await query(`SELECT key, value FROM app_settings WHERE key IN ('orders', 'tax')`)).rows;
    expect(rows).toEqual([{ key: 'tax', value: { mode: 'exclusive', label: 'TVA', rates: [{ name: 'TVA', rate: 19.25, isDefault: true }] } }]);
  });

  it('a legacy rate of 0 becomes "no tax"', async () => {
    await query(`INSERT INTO app_settings (key, value) VALUES ('orders', '{"defaultTaxRate": 0, "taxLabel": ""}'::jsonb)`);
    await query(SQL);
    const tax = (await query(`SELECT value FROM app_settings WHERE key = 'tax'`)).rows[0].value;
    expect(tax).toEqual({ mode: 'none', label: 'Tax', rates: [] });
  });

  it('removes the original seeded categories only when unchanged and unused', async () => {
    await query(`INSERT INTO categories (name, slug, description, sort_order) VALUES
      ('Engine Components', 'engine-components', 'High-performance engine parts and components', 1),
      ('Brake Systems', 'brake-systems', 'Brake pads, rotors, and braking systems', 3),
      ('Hydraulic Parts', 'hydraulic-parts', 'Our own description', 6),
      ('Rice', 'rice', NULL, 7)`);
    const p = await createProduct({});
    await query(`INSERT INTO product_categories (product_id, category_id) SELECT $1, id FROM categories WHERE slug = 'brake-systems'`, [p]);
    await query(SQL);
    const left = (await query(`SELECT slug FROM categories ORDER BY slug`)).rows.map((r) => r.slug);
    expect(left).toEqual(['brake-systems', 'hydraulic-parts', 'rice']);
  });

  it('widened money columns hold large XAF amounts', async () => {
    const big = '125000000.00'; // above the old DECIMAL(10,2) limit of 99 999 999.99
    const r = await query(`INSERT INTO orders (order_number, total, subtotal, currency) VALUES ('BIG-1', $1, $1, 'XAF') RETURNING total`, [big]);
    expect(r.rows[0].total).toBe(big);
  });

  it('no default currency or country remains', async () => {
    const d = (await query(`SELECT table_name, column_name, column_default FROM information_schema.columns
      WHERE (table_name, column_name) IN (('orders', 'currency'), ('customer_addresses', 'country'))`)).rows;
    expect(d.every((c) => c.column_default === null)).toBe(true);
  });
});
