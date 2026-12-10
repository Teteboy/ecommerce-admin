import { OPERATIONS } from '../src/ai/operations';
import { ALL_SCOPES, Scope } from '../src/ai/scopes';
import { hashKey, KEY_PATTERN } from '../src/services/apiKeyService';
import { query } from '../src/config/database';
import { api, auth, closeDb, createProduct, resetDb, setSettings, userWithToken } from './helpers';

let admin: { id: string; token: string };
const AI = '/api/v1/ai';

async function newKey(scopes: Scope[] | string[], extra: Record<string, unknown> = {}, token = admin.token) {
  const res = await api().post('/api/ai-keys').set(auth(token)).send({ name: `key-${Math.random()}`, scopes, ...extra });
  if (res.status !== 201) throw new Error(`key creation failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { key: res.body.data.key as string, id: res.body.data.apiKey.id as string, body: res.body };
}
const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });
const ik = () => `test-${Date.now()}-${Math.random().toString(36).slice(2)}`;

beforeEach(async () => {
  await resetDb();
  await query('TRUNCATE api_keys, idempotency_keys CASCADE');
  admin = await userWithToken('admin');
});
afterAll(closeDb);

describe('API key management (dashboard)', () => {
  it('creates a key that is shown once and stored only as a hash', async () => {
    const { key, id, body } = await newKey(['products:read']);
    // Parse with the documented format. The secret is base64url and may itself contain "_",
    // so splitting the key on "_" would cut it at the wrong place.
    const parts = KEY_PATTERN.exec(key);
    expect(parts).not.toBeNull();
    const [, prefix, secret] = parts!;
    expect(secret).toHaveLength(43);
    expect(body.message).toMatch(/will not be shown again/);
    expect(JSON.stringify(body)).not.toMatch(/key_hash|keyHash/);

    // Only a SHA-256 hash of the whole key is stored, never the key or its secret part.
    const row = (await query('SELECT * FROM api_keys WHERE id = $1', [id])).rows[0];
    expect(row.key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.key_hash).toBe(hashKey(key));
    expect(row.prefix).toContain(prefix);
    for (const value of Object.values(row)) {
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      expect(text ?? '').not.toContain(secret);
    }

    // Later reads never return the key or its hash.
    const list = await api().get('/api/ai-keys').set(auth(admin.token));
    expect(JSON.stringify(list.body)).not.toContain(secret);
    expect(JSON.stringify(list.body)).not.toContain(row.key_hash);
    const one = await api().get(`/api/ai-keys/${id}`).set(auth(admin.token));
    expect(one.status).toBe(200);
    expect(JSON.stringify(one.body)).not.toContain(secret);
    expect(JSON.stringify(one.body)).not.toContain(row.key_hash);
    expect(list.body.data[0]).toMatchObject({ id, prefix: row.prefix, scopes: ['products:read'], status: 'active' });
  });

  it('parses keys whose secret contains underscores and dashes', () => {
    const secret = '_ab_cd-ef_' + 'x'.repeat(33); // 43 characters, starts with "_"
    const key = `skz_0123456789ab_${secret}`;
    const m = KEY_PATTERN.exec(key);
    expect(m && m[1]).toBe('0123456789ab');
    expect(m && m[2]).toBe(secret);
    expect(key.split('_')[2]).toBe(''); // what the old test did: an empty "secret"
    expect(KEY_PATTERN.test(`skz_0123456789ab_${secret}x`)).toBe(false);
    expect(KEY_PATTERN.test(`skz_0123456789AB_${secret}`)).toBe(false);
  });

  it('returns a different key on each creation and never repeats it', async () => {
    const a = await newKey(['products:read']);
    const b = await newKey(['products:read']);
    expect(a.key).not.toBe(b.key);
    const list = await api().get('/api/ai-keys').set(auth(admin.token));
    for (const k of [a.key, b.key]) expect(JSON.stringify(list.body)).not.toContain(KEY_PATTERN.exec(k)![2]);
  });

  it('describes the API for the AI Integration page (admins only)', async () => {
    const res = await api().get('/api/ai-keys/meta').set(auth(admin.token));
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.apiVersion).toBe('v1');
    expect(d.baseUrl).toMatch(/\/api\/v1\/ai$/);
    expect(d.activeKeys).toBe(0);
    expect(d.rateLimitPerMinute).toBeGreaterThan(0);
    expect(d.scopes.map((s: any) => s.scope)).toEqual(ALL_SCOPES);
    expect(d.operations).toHaveLength(OPERATIONS.length);
    const create = d.operations.find((o: any) => o.id === 'createProduct');
    expect(create).toMatchObject({ method: 'POST', path: '/api/v1/ai/products', scope: 'products:create', idempotency: 'required' });
    expect(create.confirmation).toBeTruthy();
    expect(create.fields.find((f: any) => f.name === 'sku')).toMatchObject({ in: 'body', required: true });
    const get = d.operations.find((o: any) => o.id === 'getProduct');
    expect(get.path).toBe('/api/v1/ai/products/{id}');

    await newKey(['products:read']);
    expect((await api().get('/api/ai-keys/meta').set(auth(admin.token))).body.data.activeKeys).toBe(1);
    const manager = await userWithToken('manager');
    expect((await api().get('/api/ai-keys/meta').set(auth(manager.token))).status).toBe(403);
  });

  it('lists recent activity without key material', async () => {
    const { key } = await newKey(['products:read']);
    const res = await api().get('/api/ai-keys/activity?limit=10').set(auth(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ action: 'ai_key.created', outcome: 'success' });
    expect(JSON.stringify(res.body)).not.toContain(key);
    expect((await api().get('/api/ai-keys/activity?limit=500').set(auth(admin.token))).status).toBe(400);
  });

  it('validates scopes, expiry and IP entries', async () => {
    const bad = (b: object) => api().post('/api/ai-keys').set(auth(admin.token)).send({ name: 'x', scopes: ['products:read'], ...b });
    expect((await bad({ scopes: ['root:all'] })).status).toBe(400);
    expect((await bad({ scopes: [] })).status).toBe(400);
    expect((await bad({ expiresAt: '2001-01-01T00:00:00Z' })).status).toBe(400);
    expect((await bad({ allowedIps: ['not-an-ip'] })).status).toBe(400);
    expect((await bad({ allowedIps: ['10.0.0.0/33'] })).status).toBe(400);
    expect((await bad({ allowedIps: ['10.0.0.0/8', '2001:db8::/32', '203.0.113.7'] })).status).toBe(201);
  });

  it('is restricted to administrators and audited', async () => {
    const manager = await userWithToken('manager');
    expect((await api().get('/api/ai-keys').set(auth(manager.token))).status).toBe(403);
    expect((await api().post('/api/ai-keys').set(auth(manager.token)).send({ name: 'x', scopes: ['products:read'] })).status).toBe(403);
    const { id, key } = await newKey(['products:read']);
    const audit = (await query(`SELECT action, details::text AS d FROM audit_log WHERE target_id = $1`, [id])).rows;
    expect(audit.map((a) => a.action)).toEqual(['ai_key.created']);
    expect(audit[0].d).not.toContain(key);
  });

  it('dashboard sessions cannot call the AI API, and keys cannot call the dashboard API', async () => {
    const { key } = await newKey(ALL_SCOPES);
    expect((await api().get(`${AI}/status`).set(auth(admin.token))).status).toBe(401);
    expect((await api().get('/api/products').set(bearer(key))).status).toBe(401);
  });
});

describe('API key authentication', () => {
  it('accepts Authorization: Bearer and X-API-Key', async () => {
    const { key } = await newKey(['products:read']);
    expect((await api().get(`${AI}/status`).set(bearer(key))).status).toBe(200);
    expect((await api().get(`${AI}/status`).set('X-API-Key', key)).status).toBe(200);
  });

  it('rejects missing, malformed and unknown keys', async () => {
    const { key } = await newKey(['products:read']);
    expect((await api().get(`${AI}/status`)).status).toBe(401);
    expect((await api().get(`${AI}/status`).set(bearer('nope'))).status).toBe(401);
    const tampered = key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A');
    expect((await api().get(`${AI}/status`).set(bearer(tampered))).status).toBe(401);
  });

  it('revoked keys stop working immediately', async () => {
    const { key, id } = await newKey(['products:read']);
    expect((await api().post(`/api/ai-keys/${id}/revoke`).set(auth(admin.token)).send({ reason: 'test' })).status).toBe(200);
    const res = await api().get(`${AI}/status`).set(bearer(key));
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/revoked/);
    expect((await query(`SELECT outcome FROM audit_log WHERE action = 'ai.auth'`)).rows).toEqual([{ outcome: 'denied' }]);
  });

  it('expired keys stop working', async () => {
    const { key, id } = await newKey(['products:read']);
    await query(`UPDATE api_keys SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE id = $1`, [id]);
    const res = await api().get(`${AI}/status`).set(bearer(key));
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/expired/);
  });

  it('enforces the IP allow-list', async () => {
    const blocked = await newKey(['products:read'], { allowedIps: ['203.0.113.0/24'] });
    const allowed = await newKey(['products:read'], { allowedIps: ['127.0.0.1', '::1'] });
    expect((await api().get(`${AI}/status`).set(bearer(blocked.key))).status).toBe(401);
    expect((await api().get(`${AI}/status`).set(bearer(allowed.key))).status).toBe(200);
  });

  it('keys stop working when the issuing administrator is deactivated', async () => {
    const { key } = await newKey(['products:read']);
    await query('UPDATE users SET is_active = false WHERE id = $1', [admin.id]);
    expect((await api().get(`${AI}/status`).set(bearer(key))).status).toBe(401);
  });

  it('rotation issues a new key; the old one works during the grace period only', async () => {
    const old = await newKey(['products:read']);
    const rot = await api().post(`/api/ai-keys/${old.id}/rotate`).set(auth(admin.token)).send({ graceHours: 1 });
    expect(rot.status).toBe(201);
    const fresh = rot.body.data.key;
    expect(fresh).not.toBe(old.key);
    expect((await api().get(`${AI}/status`).set(bearer(fresh))).status).toBe(200);
    expect((await api().get(`${AI}/status`).set(bearer(old.key))).status).toBe(200);
    await query(`UPDATE api_keys SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE id = $1`, [old.id]);
    expect((await api().get(`${AI}/status`).set(bearer(old.key))).status).toBe(401);

    const immediate = await api().post(`/api/ai-keys/${rot.body.data.apiKey.id}/rotate`).set(auth(admin.token)).send({ graceHours: 0 });
    expect((await api().get(`${AI}/status`).set(bearer(fresh))).status).toBe(401);
    expect((await api().get(`${AI}/status`).set(bearer(immediate.body.data.key))).status).toBe(200);
  });

  it('records last use without storing the key', async () => {
    const { key, id } = await newKey(['products:read']);
    await api().get(`${AI}/status`).set(bearer(key));
    const row = (await query('SELECT last_used_at, host(last_used_ip) AS ip FROM api_keys WHERE id = $1', [id])).rows[0];
    expect(row.last_used_at).not.toBeNull();
  });
});

describe('scopes (master prompt §6.2)', () => {
  const sample = (path: string) =>
    path
      .replace(':id', '7c9e6679-7425-40de-944b-e07fc1f90ae7')
      .replace(':productId', '7c9e6679-7425-40de-944b-e07fc1f90ae7')
      .replace(':type', 'sales');

  it.each(OPERATIONS.filter((o) => o.scope))('$method $path is refused without $scope', async (op) => {
    const others = ALL_SCOPES.filter((s) => s !== op.scope);
    const { key } = await newKey(others);
    const res = await (api() as any)[op.method](`${AI}${sample(op.path)}`).set(bearer(key)).set('Idempotency-Key', ik()).send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSION');
    expect(res.body.error.details.requiredScope).toBe(op.scope);
  });

  it('a read-only key cannot change anything', async () => {
    const p = await createProduct({ stock: 5 });
    const { key } = await newKey(['products:read', 'orders:read', 'customers:read', 'inventory:read', 'analytics:read', 'reports:read']);
    const writes = [
      api().post(`${AI}/products`).set(bearer(key)).set('Idempotency-Key', ik()).send({ name: 'X', sku: 'X', price: 1 }),
      api().patch(`${AI}/products/${p}`).set(bearer(key)).send({ price: 0 }),
      api().delete(`${AI}/products/${p}?confirm=true`).set(bearer(key)),
      api().patch(`${AI}/inventory/${p}`).set(bearer(key)).set('Idempotency-Key', ik()).send({ setTo: 0, reason: 'test' }),
    ];
    for (const r of await Promise.all(writes)) expect(r.status).toBe(403);
    expect((await query('SELECT price, stock_quantity FROM products WHERE id = $1', [p])).rows[0]).toEqual({ price: '10.00', stock_quantity: 5 });
    expect((await query(`SELECT COUNT(*)::int n FROM audit_log WHERE action = 'ai.scope' AND outcome = 'denied'`)).rows[0].n).toBe(4);
  });

  it('capabilities report what this key may call', async () => {
    const { key } = await newKey(['inventory:read']);
    const res = await api().get(`${AI}/capabilities`).set(bearer(key));
    expect(res.body.data.authorizedScopes).toEqual(['inventory:read']);
    const byId = Object.fromEntries(res.body.data.operations.map((o: any) => [o.id, o]));
    expect(byId.listLowStock.allowed).toBe(true);
    expect(byId.adjustInventory.allowed).toBe(false);
    expect(byId.adjustInventory.idempotencyKey).toBe('required');
    expect(byId.deleteProduct.confirmBeforeCalling).toMatch(/confirm/i);
    expect(res.body.data.operations).toHaveLength(OPERATIONS.length);
  });
});

describe('status and OpenAPI', () => {
  it('status reports versions, store settings and the key (never the secret)', async () => {
    await setSettings('general', { currency: 'XAF', timezone: 'Africa/Douala' });
    const { key } = await newKey(['orders:read']);
    const res = await api().get(`${AI}/status`).set(bearer(key));
    expect(res.body).toMatchObject({ success: true, data: { connected: true, apiVersion: 'v1', store: { currency: 'XAF', timezone: 'Africa/Douala' } } });
    expect(res.body.data.apiKey.scopes).toEqual(['orders:read']);
    expect(JSON.stringify(res.body)).not.toContain(key);
    expect(res.body.meta.requestId).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toMatch(/DB_|JWT|password|secret/i);
  });

  it('serves an OpenAPI document covering every operation', async () => {
    const { key } = await newKey(['products:read']);
    const res = await api().get(`${AI}/openapi.json`).set(bearer(key));
    expect(res.body.openapi).toBe('3.1.0');
    const ops = Object.values(res.body.paths).flatMap((p: any) => Object.values(p).map((o: any) => o.operationId));
    expect(ops.sort()).toEqual(OPERATIONS.map((o) => o.id).sort());
    expect(res.body.paths['/api/v1/ai/inventory/{productId}'].patch.parameters.find((p: any) => p.name === 'Idempotency-Key').required).toBe(true);
  });

  it('unknown AI paths answer 404 with a pointer to capabilities', async () => {
    const { key } = await newKey(['products:read']);
    const res = await api().get(`${AI}/does-not-exist`).set(bearer(key));
    expect(res.status).toBe(404);
    expect(res.body.error.message).toMatch(/capabilities/);
  });
});

describe('products', () => {
  it('creates a product; requires an Idempotency-Key and replays retries', async () => {
    const { key } = await newKey(['products:create', 'products:read']);
    const body = { name: 'Premium Rice', sku: 'RICE-AI', price: 4500, initialStock: 12 };
    expect((await api().post(`${AI}/products`).set(bearer(key)).send(body)).status).toBe(400);
    const k = ik();
    const first = await api().post(`${AI}/products`).set(bearer(key)).set('Idempotency-Key', k).send(body);
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ name: 'Premium Rice', sku: 'RICE-AI', price: 4500, stockQuantity: 12 });
    const retry = await api().post(`${AI}/products`).set(bearer(key)).set('Idempotency-Key', k).send(body);
    expect(retry.status).toBe(201);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.body.data.id).toBe(first.body.data.id);
    expect((await query(`SELECT COUNT(*)::int n FROM products WHERE sku = 'RICE-AI'`)).rows[0].n).toBe(1);
    const reused = await api().post(`${AI}/products`).set(bearer(key)).set('Idempotency-Key', k).send({ ...body, price: 1 });
    expect(reused.status).toBe(409);
    expect(reused.body.error.details.reason).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('reports missing mandatory fields and refuses unknown or stock fields', async () => {
    const { key } = await newKey(['products:create', 'products:update']);
    const missing = await api().post(`${AI}/products`).set(bearer(key)).set('Idempotency-Key', ik()).send({ name: 'No price' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details.map((d: any) => d.field)).toEqual(expect.arrayContaining(['sku', 'price']));
    const p = await createProduct();
    expect((await api().patch(`${AI}/products/${p}`).set(bearer(key)).send({ stockQuantity: 3 })).status).toBe(400);
    expect((await api().patch(`${AI}/products/${p}`).set(bearer(key)).send({ colour: 'red' })).status).toBe(400);
  });

  it('hides cost prices unless products:read_cost is granted', async () => {
    const p = await createProduct({ cost: 3 });
    const plain = await newKey(['products:read']);
    const withCost = await newKey(['products:read', 'products:read_cost']);
    expect((await api().get(`${AI}/products/${p}`).set(bearer(plain.key))).body.data).not.toHaveProperty('costPrice');
    expect((await api().get(`${AI}/products/${p}`).set(bearer(withCost.key))).body.data.costPrice).toBe(3);
  });

  it('lists with pagination in meta and filters', async () => {
    await createProduct({ name: 'Rice', stock: 2 });
    await createProduct({ name: 'Oil', stock: 50 });
    const { key } = await newKey(['products:read']);
    const res = await api().get(`${AI}/products?stockBelow=10`).set(bearer(key));
    expect(res.body.data.map((p: any) => p.name)).toEqual(['Rice']);
    expect(res.body.meta.pagination).toMatchObject({ page: 1, total: 1 });
  });

  it('deletion requires confirm=true and reports archive vs delete', async () => {
    const p = await createProduct();
    const { key } = await newKey(['products:delete']);
    expect((await api().delete(`${AI}/products/${p}`).set(bearer(key))).status).toBe(400);
    const res = await api().delete(`${AI}/products/${p}?confirm=true`).set(bearer(key));
    expect(res.body.data.result).toBe('deleted');
  });

  it('audits AI writes with the key as actor', async () => {
    const { key, id } = await newKey(['products:create']);
    const r = await api().post(`${AI}/products`).set(bearer(key)).set('Idempotency-Key', ik()).send({ name: 'A', sku: 'A-1', price: 1 });
    const row = (await query(`SELECT actor_type, actor_id, details FROM audit_log WHERE action = 'product.created' AND target_id = $1`, [r.body.data.id])).rows[0];
    expect(row).toMatchObject({ actor_type: 'api_key', actor_id: id });
    expect(row.details.via).toBe('ai');
  });
});

describe('orders', () => {
  async function seedOrder() {
    const c = (await query(`INSERT INTO customers (email, first_name, last_name, phone) VALUES ('jane@example.test','Jane','Doe','+237600000000') RETURNING id`)).rows[0].id;
    const a = (await query(`INSERT INTO customer_addresses (customer_id, first_name, last_name, address_line_1, city, postal_code, country) VALUES ($1,'Jane','Doe','1 Rue','Yaoundé','000','CM') RETURNING id`, [c])).rows[0].id;
    const o = (await query(`INSERT INTO orders (order_number, customer_id, shipping_address_id, total, status, currency) VALUES ('ORD-001', $1, $2, 100, 'pending', 'XAF') RETURNING id`, [c, a])).rows[0].id;
    return { c, o };
  }

  it('finds an order by number; phone and address only with customers:read', async () => {
    await seedOrder();
    const ordersOnly = await newKey(['orders:read']);
    const both = await newKey(['orders:read', 'customers:read']);
    const a = (await api().get(`${AI}/orders/ORD-001`).set(bearer(ordersOnly.key))).body.data;
    expect(a.customer).toEqual({ id: expect.any(String), name: 'Jane Doe', email: 'jane@example.test' });
    expect(a).not.toHaveProperty('shippingAddress');
    expect(JSON.stringify(a)).not.toContain('+237600000000');
    expect(a.allowedNextStatuses).toEqual(['confirmed', 'processing', 'cancelled']);
    const b = (await api().get(`${AI}/orders/ORD-001`).set(bearer(both.key))).body.data;
    expect(b.customer.phone).toBe('+237600000000');
    expect(b.shippingAddress.city).toBe('Yaoundé');
  });

  it('changes status by order number with optimistic check; payment status is refused', async () => {
    await seedOrder();
    const { key } = await newKey(['orders:update']);
    const stale = await api().patch(`${AI}/orders/ORD-001/status`).set(bearer(key)).send({ status: 'processing', expectedCurrentStatus: 'confirmed' });
    expect(stale.status).toBe(409);
    const ok = await api().patch(`${AI}/orders/ORD-001/status`).set(bearer(key)).send({ status: 'processing', expectedCurrentStatus: 'pending' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ orderNumber: 'ORD-001', previousStatus: 'pending', status: 'processing' });
    const pay = await api().patch(`${AI}/orders/ORD-001/status`).set(bearer(key)).send({ status: 'shipped', paymentStatus: 'paid' });
    expect(pay.status).toBe(400);
    expect((await query(`SELECT payment_status FROM orders WHERE order_number = 'ORD-001'`)).rows[0].payment_status).toBe('pending');
    const bad = await api().patch(`${AI}/orders/ORD-001/status`).set(bearer(key)).send({ status: 'delivered' });
    expect(bad.status).toBe(409);
    expect(bad.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('lists pending orders', async () => {
    await seedOrder();
    const { key } = await newKey(['orders:read']);
    const res = await api().get(`${AI}/orders?status=pending`).set(bearer(key));
    expect(res.body.data.map((o: any) => o.orderNumber)).toEqual(['ORD-001']);
  });
});

describe('customers', () => {
  it('purchase history needs customers:read and orders:read', async () => {
    const c = (await query(`INSERT INTO customers (email) VALUES ('k@example.test') RETURNING id`)).rows[0].id;
    await query(`INSERT INTO orders (order_number, customer_id, total, currency) VALUES ('O-1', $1, 10, 'XAF')`, [c]);
    const onlyCustomers = await newKey(['customers:read']);
    expect((await api().get(`${AI}/customers/${c}/orders`).set(bearer(onlyCustomers.key))).status).toBe(403);
    const both = await newKey(['customers:read', 'orders:read']);
    const res = await api().get(`${AI}/customers/${c}/orders`).set(bearer(both.key));
    expect(res.body.data.map((o: any) => o.orderNumber)).toEqual(['O-1']);
  });
});

describe('inventory', () => {
  it('adjusts stock with a reason, idempotently, and never below zero', async () => {
    const p = await createProduct({ stock: 4 });
    const { key } = await newKey(['inventory:update', 'inventory:read']);
    expect((await api().patch(`${AI}/inventory/${p}`).set(bearer(key)).set('Idempotency-Key', ik()).send({ adjustment: 5 })).status).toBe(400); // no reason
    const k = ik();
    const send = () => api().patch(`${AI}/inventory/${p}`).set(bearer(key)).set('Idempotency-Key', k).send({ adjustment: 20, reason: 'Supplier delivery' });
    const [a, b] = [await send(), await send()];
    expect(a.body.data).toMatchObject({ previousStock: 4, change: 20, newStock: 24 });
    expect(b.body.data).toEqual(a.body.data);
    expect((await query('SELECT stock_quantity FROM products WHERE id = $1', [p])).rows[0].stock_quantity).toBe(24);
    const under = await api().patch(`${AI}/inventory/${p}`).set(bearer(key)).set('Idempotency-Key', ik()).send({ adjustment: -100, reason: 'Damaged' });
    expect(under.status).toBe(409);
    expect(under.body.error.code).toBe('INSUFFICIENT_STOCK');
    const detail = await api().get(`${AI}/inventory/${p}`).set(bearer(key));
    expect(detail.body.data.history[0]).toMatchObject({ change: 20, balanceAfter: 24, reason: 'Supplier delivery' });
  });

  it('concurrent retries with the same key apply the change once', async () => {
    const p = await createProduct({ stock: 0 });
    const { key } = await newKey(['inventory:update']);
    const k = ik();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api().patch(`${AI}/inventory/${p}`).set(bearer(key)).set('Idempotency-Key', k).send({ adjustment: 1, reason: 'Recount' })),
    );
    expect(results.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
    results.forEach((r) => expect([200, 409]).toContain(r.status));
    expect((await query('SELECT stock_quantity FROM products WHERE id = $1', [p])).rows[0].stock_quantity).toBe(1);
  });

  it('refuses setTo when stock changed since it was read', async () => {
    const p = await createProduct({ stock: 7 });
    const { key } = await newKey(['inventory:update']);
    const res = await api().patch(`${AI}/inventory/${p}`).set(bearer(key)).set('Idempotency-Key', ik()).send({ setTo: 10, expectedCurrentStock: 5, reason: 'Stock count' });
    expect(res.status).toBe(409);
    expect(res.body.error.details.currentStock).toBe(7);
  });

  it('lists products with fewer than N units', async () => {
    await createProduct({ name: 'Four', stock: 4 });
    await createProduct({ name: 'Six', stock: 6 });
    const { key } = await newKey(['inventory:read']);
    const res = await api().get(`${AI}/inventory/low-stock?threshold=5`).set(bearer(key));
    expect(res.body.data.map((r: any) => [r.name, r.stockQuantity])).toEqual([['Four', 4]]);
  });
});

describe('analytics and reports', () => {
  beforeEach(async () => {
    await setSettings('general', { currency: 'XAF', timezone: 'Africa/Douala' });
    const p = await createProduct({ name: 'Rice' });
    for (const [at, total, status] of [
      ['2026-03-05T12:00:00Z', 1000, 'delivered'],
      ['2026-03-06T12:00:00Z', 3000, 'delivered'],
      ['2026-02-10T12:00:00Z', 2000, 'delivered'],
      ['2026-03-07T12:00:00Z', 500, 'cancelled'],
    ] as const) {
      const o = (await query(`INSERT INTO orders (order_number, status, payment_status, total, currency, created_at) VALUES ($1, $2, 'paid', $3, 'XAF', $4) RETURNING id`, [`T-${at}`, status, total, at])).rows[0].id;
      await query(`INSERT INTO order_items (order_id, product_id, product_name, sku, quantity, price, total) VALUES ($1, $2, 'Rice', 'R', 2, $3, $4)`, [o, p, total / 2, total]);
    }
  });

  it('revenue compares with the previous period', async () => {
    const { key } = await newKey(['analytics:read']);
    const res = await api().get(`${AI}/analytics/revenue?startDate=2026-03-01&endDate=2026-03-31`).set(bearer(key));
    expect(res.body.data).toMatchObject({ currency: 'XAF', current: { revenue: 4000, paidOrders: 2 }, previous: { revenue: 2000 }, change: { revenuePercent: 100 } });
  });

  it('top products and order distribution', async () => {
    const { key } = await newKey(['analytics:read']);
    const top = await api().get(`${AI}/analytics/top-products?startDate=2026-03-01&endDate=2026-03-31`).set(bearer(key));
    expect(top.body.data[0]).toMatchObject({ rank: 1, name: 'Rice', quantitySold: 4, revenue: 4000, currency: 'XAF' });
    const orders = await api().get(`${AI}/analytics/orders?startDate=2026-03-01&endDate=2026-03-31`).set(bearer(key));
    expect(orders.body.data).toMatchObject({ totalOrders: 3, byStatus: { delivered: 2, cancelled: 1 } });
  });

  it('builds a monthly sales report as JSON and CSV', async () => {
    const { key } = await newKey(['reports:read']);
    const json = await api().get(`${AI}/reports/sales?period=monthly&startDate=2026-01-01&endDate=2026-03-31`).set(bearer(key));
    expect(json.body.data.summary.revenue).toBe(6000);
    expect(json.body.data.rows).toEqual([
      ['2026-02-01', 1, 2000, 2000, 0],
      ['2026-03-01', 2, 4000, 2000, 0],
    ]);
    const csv = await api().get(`${AI}/reports/sales?period=monthly&startDate=2026-01-01&endDate=2026-03-31&format=csv`).set(bearer(key));
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.split('\r\n')[0]).toBe('"period","orders","revenue","averageOrderValue","uniqueCustomers"');
  });

  it('low-stock analytics: alert levels with units sold in the period, analytics:read only', async () => {
    const low = await createProduct({ name: 'Beans', sku: 'BEANS', stock: 1 });
    await query('UPDATE products SET low_stock_threshold = 5 WHERE id = $1', [low]);
    const o = (await query(`INSERT INTO orders (order_number, status, payment_status, total, currency, created_at) VALUES ('T-BEANS', 'delivered', 'paid', 300, 'XAF', '2026-03-08T12:00:00Z') RETURNING id`)).rows[0].id;
    await query(`INSERT INTO order_items (order_id, product_id, product_name, sku, quantity, price, total) VALUES ($1, $2, 'Beans', 'BEANS', 3, 100, 300)`, [o, low]);
    const { key } = await newKey(['analytics:read']);
    const res = await api().get(`${AI}/analytics/low-stock?startDate=2026-03-01&endDate=2026-03-31`).set(bearer(key));
    expect(res.status).toBe(200);
    const row = res.body.data.find((r: any) => r.sku === 'BEANS');
    expect(row).toMatchObject({ name: 'Beans', stockQuantity: 1, lowStockThreshold: 5, unitsSoldInPeriod: 3 });
    const denied = await api().get(`${AI}/analytics/low-stock`).set(bearer((await newKey(['inventory:read'])).key));
    expect(denied.status).toBe(403);
  });

  it('rejects malformed dates', async () => {
    const { key } = await newKey(['analytics:read']);
    expect((await api().get(`${AI}/analytics/sales?startDate=last-month`).set(bearer(key))).status).toBe(400);
    expect((await api().get(`${AI}/analytics/sales?startDate=2026-03-31&endDate=2026-03-01`).set(bearer(key))).status).toBe(400);
  });
});

describe('per-key rate limit', () => {
  it('limits each key separately', async () => {
    jest.resetModules();
    process.env.AI_RATE_LIMIT_PER_MINUTE = '3';
    const { createApp } = require('../src/app');
    const request = require('supertest');
    const limited = createApp();
    const a = await newKey(['products:read']);
    const b = await newKey(['products:read']);
    const statusesA: number[] = [];
    for (let i = 0; i < 4; i++) statusesA.push((await request(limited).get(`${AI}/status`).set(bearer(a.key))).status);
    expect(statusesA).toEqual([200, 200, 200, 429]);
    expect((await request(limited).get(`${AI}/status`).set(bearer(b.key))).status).toBe(200);
    await require('../src/config/database').closePool();
    delete process.env.AI_RATE_LIMIT_PER_MINUTE;
  });
});
