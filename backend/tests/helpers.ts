import crypto from 'crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import pool, { query } from '../src/config/database';
import { hashPassword } from '../src/lib/password';
import type { Role } from '../src/middleware/auth';

export const app = createApp();
export const api = () => request(app);

/**
 * Test passwords are generated per run (never literals), so secret scanners have nothing to flag
 * and no test credential can be reused anywhere.
 */
export const newPassword = () => `T${crypto.randomBytes(12).toString('base64url')}-9`;
export const PASSWORD = newPassword();

/** Empties every business table. The audit log is append-only and cleared by TRUNCATE (allowed). */
export async function resetDb() {
  await query(`TRUNCATE api_keys, idempotency_keys, users, customers, customer_addresses, products, categories, product_categories, product_images,
    product_variants, orders, order_items, order_status_history, inventory_transactions, analytics_events, audit_log,
    app_settings RESTART IDENTITY CASCADE`);
}

let counter = 0;
export async function createUser(role: Role, opts: { email?: string; active?: boolean; mustChange?: boolean } = {}) {
  counter += 1;
  const email = opts.email ?? `${role}${counter}@example.test`;
  const r = await query(
    `INSERT INTO users (email, password_hash, first_name, last_name, role, is_active, must_change_password)
     VALUES ($1, $2, 'Test', $3, $4, $5, $6) RETURNING id`,
    [email, await hashPassword(PASSWORD), role, role, opts.active ?? true, opts.mustChange ?? false],
  );
  return { id: r.rows[0].id as string, email };
}

export async function login(email: string, password = PASSWORD): Promise<string> {
  const res = await api().post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.token;
}

export async function userWithToken(role: Role) {
  const u = await createUser(role);
  return { ...u, token: await login(u.email) };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function createProduct(fields: { name?: string; sku?: string; price?: number; stock?: number; active?: boolean; cost?: number } = {}) {
  counter += 1;
  const r = await query(
    `INSERT INTO products (name, slug, sku, price, cost_price, stock_quantity, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      fields.name ?? `Product ${counter}`,
      `product-${counter}-${Date.now()}`,
      fields.sku ?? `SKU-${counter}-${Date.now()}`,
      fields.price ?? 10,
      fields.cost ?? null,
      fields.stock ?? 0,
      fields.active ?? true,
    ],
  );
  return r.rows[0].id as string;
}

export async function setSettings(section: string, value: object) {
  await query(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [section, JSON.stringify(value)],
  );
}

export const closeDb = () => pool.end();
