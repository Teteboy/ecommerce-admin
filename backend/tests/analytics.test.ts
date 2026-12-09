import { api, auth, closeDb, createProduct, resetDb, setSettings, userWithToken } from './helpers';
import { query } from '../src/config/database';
import { growth, previousPeriod } from '../src/services/analyticsService';

let token: string;
let product: string;

/** Inserts an order directly with a fixed timestamp so expected figures are known exactly. */
async function order(o: { at: string; total: number; status?: string; payment?: string; currency?: string; qty?: number }) {
  const id = (
    await query(
      `INSERT INTO orders (order_number, status, payment_status, total, subtotal, currency, created_at)
       VALUES ($1, $2, $3, $4, $4, $5, $6) RETURNING id`,
      [`T-${Math.random()}`, o.status ?? 'delivered', o.payment ?? 'paid', o.total, o.currency ?? 'XAF', o.at],
    )
  ).rows[0].id;
  await query(
    `INSERT INTO order_items (order_id, product_id, product_name, sku, quantity, price, total) VALUES ($1, $2, 'Rice', 'R', $3, $4, $4)`,
    [id, product, o.qty ?? 1, o.total],
  );
}

beforeAll(async () => {
  await resetDb();
  token = (await userWithToken('manager')).token;
  await setSettings('general', { currency: 'XAF', timezone: 'Africa/Douala' });
  product = await createProduct({ name: 'Rice' });
  // Period under test: 2026-03-01 .. 2026-03-31 (Africa/Douala = UTC+1)
  await order({ at: '2026-03-01T00:30:00+01:00', total: 1000 }); // first minute of the range, counted
  await order({ at: '2026-03-31T23:30:00+01:00', total: 2000 }); // last day, counted (was excluded before)
  await order({ at: '2026-03-15T12:00:00Z', total: 500, status: 'cancelled' }); // excluded: cancelled
  await order({ at: '2026-03-15T12:00:00Z', total: 700, payment: 'pending', status: 'pending' }); // excluded: unpaid
  await order({ at: '2026-03-15T12:00:00Z', total: 99, currency: 'EUR' }); // excluded: other currency
  await order({ at: '2026-04-01T00:30:00+01:00', total: 4000 }); // outside the range
  await order({ at: '2026-02-10T12:00:00Z', total: 1500, qty: 7 }); // previous period
});
afterAll(closeDb);

const get = (path: string) => api().get(path).set(auth(token));

describe('analytics correctness (BUG-13)', () => {
  it('computes revenue with the documented definition, inclusive dates and one currency', async () => {
    const res = await get('/api/analytics/sales?startDate=2026-03-01&endDate=2026-03-31');
    expect(res.status).toBe(200);
    const s = res.body.data.summary;
    expect(s.currency).toBe('XAF');
    expect(s.revenue).toBe(3000);
    expect(s.revenueOrders).toBe(2);
    expect(s.orders).toBe(4); // all XAF orders in range, any status
    expect(s.averageOrderValue).toBe(1500);
    expect(s.excludedCurrencies).toEqual([{ currency: 'EUR', orders: 1 }]);
  });

  it('filters top products by period (was all-time)', async () => {
    const res = await get('/api/analytics/sales?startDate=2026-03-01&endDate=2026-03-31');
    expect(res.body.data.productPerformance).toEqual([expect.objectContaining({ name: 'Rice', quantity_sold: 2, revenue: 3000 })]);
  });

  it('reports real growth instead of hard-coded numbers', async () => {
    const res = await get('/api/analytics/comprehensive?startDate=2026-03-01&endDate=2026-03-31');
    const m = res.body.data.metrics;
    expect(res.body.data.comparisonPeriod).toEqual({ start: '2026-01-29', end: '2026-02-28' });
    expect(m.revenueGrowth).toBe(100); // 1500 → 3000
    expect(m.orderGrowth).toBe(300); // 1 → 4 orders (any status, store currency)
    expect(m.aovGrowth).toBe(0); // 1500 → 1500
    expect([m.orderGrowth, m.revenueGrowth, m.customerGrowth, m.aovGrowth]).not.toEqual([12, 8, 5, 3]);
    expect(m.customerGrowth).toBeNull(); // no customers in either period → no invented number
  });

  it('groups series by day in the store time zone', async () => {
    const res = await get('/api/analytics/sales?startDate=2026-03-01&endDate=2026-03-31&groupBy=day');
    expect(res.body.data.sales.map((r: any) => r.period)).toEqual(['2026-03-01', '2026-03-31']);
  });

  it('rejects inverted or malformed ranges', async () => {
    expect((await get('/api/analytics/sales?startDate=2026-03-31&endDate=2026-03-01')).status).toBe(400);
    expect((await get('/api/analytics/sales?startDate=yesterday')).status).toBe(400);
  });

  it('removed the client-writable activity endpoint (SEC-16)', async () => {
    expect((await api().post('/api/analytics/activity').set(auth(token)).send({ eventType: 'x' })).status).toBe(404);
  });

  it('growth helpers', () => {
    expect(growth(150, 100)).toBe(50);
    expect(growth(5, 0)).toBeNull();
    expect(previousPeriod({ start: '2026-03-01', end: '2026-03-07' })).toEqual({ start: '2026-02-22', end: '2026-02-28' });
  });
});
