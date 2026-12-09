import { api, auth, closeDb, createProduct, resetDb, userWithToken } from './helpers';
import { query } from '../src/config/database';

let token: string;
beforeEach(async () => {
  await resetDb();
  token = (await userWithToken('manager')).token;
});
afterAll(closeDb);

const adjust = (body: object) => api().post('/api/inventory/adjust').set(auth(token)).send(body);
const stockOf = async (id: string) => (await query('SELECT stock_quantity FROM products WHERE id = $1', [id])).rows[0].stock_quantity;

describe('stock adjustments (BUG-10, SEC-16)', () => {
  it('treats numeric strings as numbers (was string concatenation: 10 + "5" = "105")', async () => {
    const p = await createProduct({ stock: 10 });
    const res = await adjust({ productId: p, type: 'add', quantity: '5' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ previousStock: 10, newStock: 15, adjustment: 5 });
  });

  it('rejects non-numeric quantities and non-UUID ids with 400 (was 500)', async () => {
    expect((await adjust({ productId: 'abc', type: 'add', quantity: 1 })).status).toBe(400);
    expect((await adjust({ productId: await createProduct(), type: 'add', quantity: 'many' })).status).toBe(400);
  });

  it('rejects removing more than is in stock instead of silently clamping', async () => {
    const p = await createProduct({ stock: 3 });
    const res = await adjust({ productId: p, type: 'remove', quantity: 5 });
    expect(res.status).toBe(409);
    expect(await stockOf(p)).toBe(3);
  });

  it('records signed deltas and balances for add, remove and set', async () => {
    const p = await createProduct({ stock: 10 });
    await adjust({ productId: p, type: 'add', quantity: 5 });
    await adjust({ productId: p, type: 'remove', quantity: 2 });
    await adjust({ productId: p, type: 'set', quantity: 20 });
    const rows = (await query('SELECT transaction_type, quantity, balance_after FROM inventory_transactions WHERE product_id = $1 ORDER BY created_at, id', [p])).rows;
    expect(rows).toEqual([
      { transaction_type: 'stock_in', quantity: 5, balance_after: 15 },
      { transaction_type: 'stock_out', quantity: -2, balance_after: 13 },
      { transaction_type: 'adjustment', quantity: 7, balance_after: 20 },
    ]);
  });

  it('does not lose updates under concurrency', async () => {
    const p = await createProduct({ stock: 0 });
    await Promise.all(Array.from({ length: 20 }, () => adjust({ productId: p, type: 'add', quantity: 1 })));
    expect(await stockOf(p)).toBe(20);
    expect((await query('SELECT SUM(quantity)::int s FROM inventory_transactions WHERE product_id = $1', [p])).rows[0].s).toBe(20);
  });

  it('bounds and validates the transactions limit', async () => {
    expect((await api().get('/api/inventory/transactions?limit=abc').set(auth(token))).status).toBe(400);
    expect((await api().get('/api/inventory/transactions?limit=100000').set(auth(token))).status).toBe(400);
  });

  it('lists low stock with an optional custom threshold', async () => {
    await createProduct({ name: 'Two', stock: 2 });
    await createProduct({ name: 'Eight', stock: 8 });
    const res = await api().get('/api/inventory/alerts?threshold=5').set(auth(token));
    expect(res.body.data.map((r: any) => r.name)).toEqual(['Two']);
  });
});
