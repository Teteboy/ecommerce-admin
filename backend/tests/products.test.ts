import { api, auth, closeDb, createProduct, resetDb, userWithToken } from './helpers';
import { query } from '../src/config/database';

let token: string;
beforeEach(async () => {
  await resetDb();
  token = (await userWithToken('manager')).token;
});
afterAll(closeDb);

const category = async (name = 'Cat') =>
  (await query(`INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`, [name, `${name.toLowerCase()}-${Date.now()}-${Math.random()}`])).rows[0].id;

describe('SQL injection through categoryIds (SEC-02)', () => {
  it('rejects the payload used in the audit and leaves data untouched', async () => {
    const victim = await createProduct({ sku: 'DT-1', price: 5 });
    const cat = await category();
    const res = await api().post('/api/products').set(auth(token)).send({
      name: 'Inj', sku: 'INJ-1', price: 1,
      categoryIds: [`${cat}'); UPDATE products SET price=0.01 WHERE sku='DT-1'; --`],
    });
    expect(res.status).toBe(400);
    expect((await query('SELECT price FROM products WHERE id = $1', [victim])).rows[0].price).toBe('5.00');
    expect((await query(`SELECT COUNT(*)::int n FROM products WHERE sku = 'INJ-1'`)).rows[0].n).toBe(0);
  });

  it('rejects unknown category ids without leaving an orphan product (BUG-09)', async () => {
    const res = await api().post('/api/products').set(auth(token)).send({ name: 'X', sku: 'X-1', price: 1, categoryIds: ['7c9e6679-7425-40de-944b-e07fc1f90ae7'] });
    expect(res.status).toBe(400);
    expect((await query(`SELECT COUNT(*)::int n FROM products WHERE sku = 'X-1'`)).rows[0].n).toBe(0);
  });
});

describe('product CRUD', () => {
  it('creates a product with categories and opening stock recorded in the ledger', async () => {
    const cat = await category('Rice');
    const res = await api().post('/api/products').set(auth(token)).send({ name: 'Premium Rice', sku: 'RICE-1', price: 12.5, stockQuantity: 40, categoryIds: [cat] });
    expect(res.status).toBe(201);
    expect(res.body.data.categories).toEqual([expect.objectContaining({ id: cat, name: 'Rice' })]);
    expect(res.body.data.stock_quantity).toBe(40);
    const ledger = (await query('SELECT quantity, balance_after, transaction_type FROM inventory_transactions WHERE product_id = $1', [res.body.data.id])).rows;
    expect(ledger).toEqual([{ quantity: 40, balance_after: 40, transaction_type: 'stock_in' }]);
  });

  it('returns product detail with images, categories and variants (BUG-02)', async () => {
    const id = await createProduct();
    const cat = await category();
    await query('INSERT INTO product_categories VALUES ($1, $2)', [id, cat]);
    await query(`INSERT INTO product_images (product_id, image_url, is_primary) VALUES ($1, '/uploads/a.png', true), ($1, '/uploads/b.png', false)`, [id]);
    const res = await api().get(`/api/products/${id}`).set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.data.images).toHaveLength(2);
    expect(res.body.data.categories).toHaveLength(1);
    expect(res.body.data.variants).toEqual([]);
  });

  it('generates unique slugs for identical names (BUG-09)', async () => {
    const a = await api().post('/api/products').set(auth(token)).send({ name: 'Café Noir', sku: 'C-1', price: 1 });
    const b = await api().post('/api/products').set(auth(token)).send({ name: 'Cafe noir', sku: 'C-2', price: 1 });
    expect(a.body.data.slug).toBe('cafe-noir');
    expect(b.body.data.slug).toBe('cafe-noir-2');
  });

  it('rejects duplicate SKUs with 409', async () => {
    await createProduct({ sku: 'DUP' });
    expect((await api().post('/api/products').set(auth(token)).send({ name: 'D', sku: 'DUP', price: 1 })).status).toBe(409);
  });

  it('records stock edits from the product form in the ledger', async () => {
    const id = await createProduct({ stock: 10 });
    const res = await api().patch(`/api/products/${id}`).set(auth(token)).send({ stockQuantity: 7, price: 3 });
    expect(res.status).toBe(200);
    const l = (await query('SELECT quantity, balance_after FROM inventory_transactions WHERE product_id = $1', [id])).rows;
    expect(l).toEqual([{ quantity: -3, balance_after: 7 }]);
  });

  it('archives instead of deleting a product that appears in orders (D6)', async () => {
    const id = await createProduct();
    const o = (await query(`INSERT INTO orders (order_number, total, currency) VALUES ('O-1', 10, 'XAF') RETURNING id`)).rows[0].id;
    await query(`INSERT INTO order_items (order_id, product_id, product_name, sku, quantity, price, total) VALUES ($1, $2, 'p', 's', 1, 10, 10)`, [o, id]);
    const res = await api().delete(`/api/products/${id}`).set(auth(token));
    expect(res.body.data.archived).toBe(true);
    expect((await query('SELECT is_active, archived_at IS NOT NULL AS a FROM products WHERE id = $1', [id])).rows[0]).toEqual({ is_active: false, a: true });
    expect((await api().get('/api/products').set(auth(token))).body.data.products).toHaveLength(0);
  });

  it('deletes a product that has never been ordered', async () => {
    const id = await createProduct();
    expect((await api().delete(`/api/products/${id}`).set(auth(token))).body.data.archived).toBe(false);
    expect((await query('SELECT 1 FROM products WHERE id = $1', [id])).rowCount).toBe(0);
  });

  it('only allows whitelisted sort columns', async () => {
    expect((await api().get('/api/products?sortBy=password_hash').set(auth(token))).status).toBe(400);
    expect((await api().get('/api/products?sortBy=price&sortOrder=asc').set(auth(token))).status).toBe(200);
  });

  it('lists products with filters and pagination', async () => {
    await createProduct({ name: 'Low', stock: 2, price: 5 });
    await createProduct({ name: 'High', stock: 50, price: 50 });
    const res = await api().get('/api/products?stockBelow=10&limit=1').set(auth(token));
    expect(res.body.data.products.map((p: any) => p.name)).toEqual(['Low']);
    expect(res.body.data.pagination).toEqual({ page: 1, limit: 1, total: 1, pages: 1 });
  });
});
