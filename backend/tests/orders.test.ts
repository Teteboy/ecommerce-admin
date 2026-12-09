import { api, auth, closeDb, createProduct, resetDb, setSettings, userWithToken } from './helpers';
import { query } from '../src/config/database';

let manager: string;
let admin: string;
beforeEach(async () => {
  await resetDb();
  manager = (await userWithToken('manager')).token;
  admin = (await userWithToken('admin')).token;
});
afterAll(closeDb);

const stockOf = async (id: string) => (await query('SELECT stock_quantity FROM products WHERE id = $1', [id])).rows[0].stock_quantity;

describe('order creation (BUG-08, D3, D4)', () => {
  it('creates a pending/unpaid order, reserves stock and uses configured tax and currency', async () => {
    await setSettings('general', { currency: 'EUR' });
    await setSettings('tax', { mode: 'exclusive', label: 'TVA', rates: [{ name: 'TVA', rate: 19.25, isDefault: true }] });
    const p = await createProduct({ price: 3.33, stock: 10 });
    const res = await api().post('/api/orders').set(auth(manager)).send({ customerEmail: 'Buyer@Example.test', items: [{ productId: p, quantity: 3 }] });
    expect(res.status).toBe(201);
    const o = (await query('SELECT status, payment_status, currency, subtotal, tax_amount, total, tax_rate, tax_inclusive FROM orders WHERE id = $1', [res.body.data.orderId])).rows[0];
    // 3 × 3.33 = 9.99; 19.25 % of 9.99 = 1.923 → 1.92; total 11.91 — exact, no float drift.
    expect(o).toEqual({ status: 'pending', payment_status: 'pending', currency: 'EUR', subtotal: '9.99', tax_amount: '1.92', total: '11.91', tax_rate: '19.250', tax_inclusive: false });
    expect(res.body.data.total).toBe('11.91');
    expect(await stockOf(p)).toBe(7);
    const ledger = (await query(`SELECT quantity, reference_type FROM inventory_transactions WHERE product_id = $1`, [p])).rows;
    expect(ledger).toEqual([{ quantity: -3, reference_type: 'order' }]);
  });

  it('computes XAF orders in whole francs (Stage 7; 13 500 × 19.25 % was stored as 2 598.75)', async () => {
    await setSettings('general', { currency: 'XAF' });
    await setSettings('tax', { mode: 'exclusive', label: 'TVA', rates: [{ name: 'TVA', rate: 19.25, isDefault: true }] });
    const p = await createProduct({ price: 4500, stock: 10 });
    const res = await api().post('/api/orders').set(auth(manager)).send({ items: [{ productId: p, quantity: 3 }] });
    expect(res.status).toBe(201);
    const o = (await query('SELECT subtotal, tax_amount, total FROM orders WHERE id = $1', [res.body.data.orderId])).rows[0];
    expect(o).toEqual({ subtotal: '13500.00', tax_amount: '2599.00', total: '16099.00' });
  });

  it('with prices including tax, shows the tax part and does not add it', async () => {
    await setSettings('general', { currency: 'EUR' });
    await setSettings('tax', { mode: 'inclusive', label: 'VAT', rates: [{ name: 'VAT', rate: 19.25, isDefault: true }] });
    const p = await createProduct({ price: 11.91, stock: 10 });
    const res = await api().post('/api/orders').set(auth(manager)).send({ items: [{ productId: p, quantity: 1 }] });
    const o = (await query('SELECT subtotal, tax_amount, total, tax_inclusive FROM orders WHERE id = $1', [res.body.data.orderId])).rows[0];
    // 11.91 / 1.1925 = 9.987… → net 9.99, tax part 1.92; the customer pays 11.91.
    expect(o).toEqual({ subtotal: '11.91', tax_amount: '1.92', total: '11.91', tax_inclusive: true });
  });

  it('with tax mode "none", adds no tax even when rates are configured', async () => {
    await setSettings('tax', { mode: 'none', label: 'VAT', rates: [{ name: 'VAT', rate: 20, isDefault: true }] });
    const p = await createProduct({ price: 50, stock: 2 });
    const res = await api().post('/api/orders').set(auth(manager)).send({ items: [{ productId: p, quantity: 1 }] });
    const o = (await query('SELECT tax_amount, total, tax_rate FROM orders WHERE id = $1', [res.body.data.orderId])).rows[0];
    expect(o).toEqual({ tax_amount: '0.00', total: '50.00', tax_rate: '0.000' });
  });

  it('applies no tax and no hard-coded currency by default', async () => {
    const p = await createProduct({ price: 10, stock: 5 });
    const res = await api().post('/api/orders').set(auth(manager)).send({ items: [{ productId: p, quantity: 1 }] });
    const o = (await query('SELECT tax_amount, total, currency FROM orders WHERE id = $1', [res.body.data.orderId])).rows[0];
    expect(o.tax_amount).toBe('0.00');
    expect(o.total).toBe('10.00');
    expect(o.currency).not.toBe('EUR');
  });

  it('rolls back completely when any line fails (no orphan customer, no stock change)', async () => {
    const ok = await createProduct({ stock: 5 });
    const inactive = await createProduct({ stock: 5, active: false });
    const res = await api().post('/api/orders').set(auth(manager)).send({ customerEmail: 'orphan@example.test', items: [{ productId: ok, quantity: 1 }, { productId: inactive, quantity: 1 }] });
    expect(res.status).toBe(400);
    expect((await query(`SELECT COUNT(*)::int n FROM customers WHERE email = 'orphan@example.test'`)).rows[0].n).toBe(0);
    expect((await query('SELECT COUNT(*)::int n FROM orders')).rows[0].n).toBe(0);
    expect(await stockOf(ok)).toBe(5);
  });

  it('refuses orders that exceed available stock', async () => {
    const p = await createProduct({ stock: 2 });
    const res = await api().post('/api/orders').set(auth(manager)).send({ items: [{ productId: p, quantity: 3 }] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await stockOf(p)).toBe(2);
  });

  it('never oversells under concurrent orders', async () => {
    const p = await createProduct({ stock: 5 });
    const results = await Promise.all(
      Array.from({ length: 8 }, () => api().post('/api/orders').set(auth(manager)).send({ items: [{ productId: p, quantity: 1 }] })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(await stockOf(p)).toBe(0);
  });
});

describe('order status changes (BUG-22)', () => {
  async function newOrder(qty = 2, stock = 10) {
    const p = await createProduct({ stock });
    const res = await api().post('/api/orders').set(auth(manager)).send({ items: [{ productId: p, quantity: qty }] });
    return { orderId: res.body.data.orderId as string, productId: p };
  }

  it('follows the allowed transitions and records history', async () => {
    const { orderId } = await newOrder();
    expect((await api().put(`/api/orders/${orderId}/status`).set(auth(manager)).send({ status: 'processing' })).status).toBe(200);
    const bad = await api().put(`/api/orders/${orderId}/status`).set(auth(manager)).send({ status: 'pending' });
    expect(bad.status).toBe(409);
    expect(bad.body.error.code).toBe('INVALID_TRANSITION');
    const detail = await api().get(`/api/orders/${orderId}`).set(auth(manager));
    expect(detail.body.data.status_history.map((h: any) => h.toStatus)).toEqual(['pending', 'processing']);
  });

  it('returns reserved stock when an unshipped order is cancelled', async () => {
    const { orderId, productId } = await newOrder(4, 10);
    expect(await stockOf(productId)).toBe(6);
    await api().put(`/api/orders/${orderId}/status`).set(auth(manager)).send({ status: 'cancelled' });
    expect(await stockOf(productId)).toBe(10);
  });

  it('only administrators can change the payment status', async () => {
    const { orderId } = await newOrder();
    expect((await api().put(`/api/orders/${orderId}/status`).set(auth(manager)).send({ paymentStatus: 'paid' })).status).toBe(403);
    expect((await api().put(`/api/orders/${orderId}/status`).set(auth(admin)).send({ paymentStatus: 'paid' })).status).toBe(200);
  });

  it('supports optimistic concurrency with expectedCurrentStatus', async () => {
    const { orderId } = await newOrder();
    const res = await api().put(`/api/orders/${orderId}/status`).set(auth(manager)).send({ status: 'processing', expectedCurrentStatus: 'confirmed' });
    expect(res.status).toBe(409);
  });

  it('finds an order by its order number', async () => {
    const { orderId } = await newOrder();
    const num = (await query('SELECT order_number FROM orders WHERE id = $1', [orderId])).rows[0].order_number;
    expect((await api().get(`/api/orders/${num}`).set(auth(manager))).body.data.id).toBe(orderId);
  });
});
