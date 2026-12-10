/*
 * Runs the skill's scripts against a real SCHEMACKOZO E-Commerce Manager API.
 * Skipped unless these are set (CI sets them; locally point them at a test installation):
 *   SKZ_IT_ORIGIN    e.g. http://127.0.0.1:5000  (the API, or the Nginx front of a Docker install)
 *   SKZ_IT_EMAIL     an administrator account of that installation
 *   SKZ_IT_PASSWORD  its password
 * It creates its own API keys and a test product, and removes them at the end.
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const ORIGIN = process.env.SKZ_IT_ORIGIN;
const skip = !ORIGIN || !process.env.SKZ_IT_EMAIL || !process.env.SKZ_IT_PASSWORD ? 'set SKZ_IT_ORIGIN, SKZ_IT_EMAIL and SKZ_IT_PASSWORD to run' : false;
const SCRIPTS = path.join(__dirname, '..', 'connector-edition', 'schemackozo-ecommerce-manager-ai', 'scripts');
const API_URL = `${ORIGIN}/api/v1/ai`;
const SKU = `SKILL-IT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

let token;
const keys = {};
const keyIds = [];
let productId;

async function dashboard(method, url, body) {
  const res = await fetch(`${ORIGIN}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  assert.ok(res.ok, `${method} ${url}: ${res.status} ${JSON.stringify(json)}`);
  return json.data;
}

function run(script, args, key) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(SCRIPTS, script), ...args], {
      env: { PATH: process.env.PATH, SCHEMACKOZO_API_URL: API_URL, SCHEMACKOZO_API_KEY: key, SCHEMACKOZO_ALLOW_HTTP: 'true' },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => {
      assert.ok(!stdout.includes(key.slice(17)) && !stderr.includes(key.slice(17)), `${script} printed the API key`);
      resolve({ code, stdout, stderr, json: () => JSON.parse(stdout) });
    });
  });
}

before(async () => {
  if (skip) return;
  token = (await dashboard('POST', '/api/auth/login', { email: process.env.SKZ_IT_EMAIL, password: process.env.SKZ_IT_PASSWORD })).token;
  for (const [name, scopes] of [
    ['writer', ['products:read', 'products:create', 'products:delete', 'inventory:read', 'inventory:update', 'reports:read']],
    ['reader', ['products:read']],
  ]) {
    const created = await dashboard('POST', '/api/ai-keys', { name: `skill-it-${name}`, scopes });
    keys[name] = created.key;
    keyIds.push(created.apiKey.id);
  }
});

after(async () => {
  if (skip) return;
  if (productId) await run('call-api.js', ['DELETE', `/products/${productId}`, '--query', 'confirm=true'], keys.writer);
  for (const id of keyIds) await dashboard('POST', `/api/ai-keys/${id}/revoke`, { reason: 'skill integration test finished' }).catch(() => undefined);
});

test('check-configuration and validate-connection accept a real key', { skip }, async () => {
  assert.equal((await run('check-configuration.js', [], keys.reader)).code, 0);
  const r = await run('validate-connection.js', [], keys.reader);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Connected to/);
  assert.match(r.stdout, /Permissions: products:read/);
  assert.match(r.stdout, /needs products:create/);
});

test('creating a product is idempotent across a retry with the same key', { skip }, async () => {
  const idem = `skill-it-${crypto.randomUUID()}`;
  const body = JSON.stringify({ name: 'Skill integration test product', sku: SKU, price: 1500, initialStock: 10, lowStockThreshold: 2 });
  const first = await run('call-api.js', ['POST', '/products', '--data', body, '--idempotency-key', idem], keys.writer);
  assert.equal(first.code, 0, first.stdout + first.stderr);
  productId = first.json().data.id;
  const retry = await run('call-api.js', ['POST', '/products', '--data', body, '--idempotency-key', idem], keys.writer);
  assert.equal(retry.code, 0);
  assert.match(retry.stderr, /Idempotent-Replayed: true/);
  assert.equal(retry.json().data.id, productId);
  const list = await run('call-api.js', ['GET', '/products', '--query', `sku=${SKU}`], keys.reader);
  assert.equal(list.json().meta.pagination.total, 1);
});

test('stock adjustments apply once and cannot go below zero', { skip }, async () => {
  const add = await run('call-api.js', ['PATCH', `/inventory/${productId}`, '--data', '{"adjustment":5,"type":"stock_in","reason":"Skill integration delivery"}', '--idempotency-key', 'auto'], keys.writer);
  assert.equal(add.code, 0, add.stdout);
  const item = await run('call-api.js', ['GET', `/inventory/${productId}`, '--query', 'historyLimit=1'], keys.writer);
  assert.equal(item.json().data.stockQuantity, 15);
  const tooMuch = await run('call-api.js', ['PATCH', `/inventory/${productId}`, '--data', '{"adjustment":-100,"reason":"Skill integration overdraw"}', '--idempotency-key', 'auto'], keys.writer);
  assert.equal(tooMuch.code, 2);
  assert.equal(tooMuch.json().error.code, 'INSUFFICIENT_STOCK');
});

test('a key without the permission is refused with the scope named', { skip }, async () => {
  const r = await run('call-api.js', ['POST', '/products', '--data', '{"name":"x","sku":"y","price":1}', '--idempotency-key', 'auto'], keys.reader);
  assert.equal(r.code, 2);
  assert.equal(r.json().error.code, 'INSUFFICIENT_PERMISSION');
  assert.equal(r.json().error.details.requiredScope, 'products:create');
});

test('reports come through as CSV', { skip }, async () => {
  const r = await run('call-api.js', ['GET', '/reports/inventory', '--query', 'format=csv'], keys.writer);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout.split('\n')[0], /,/);
  assert.match(r.stdout, new RegExp(SKU));
});

test('a revoked key stops working at once', { skip }, async () => {
  await dashboard('POST', `/api/ai-keys/${keyIds[1]}/revoke`, { reason: 'skill integration revocation check' });
  const r = await run('validate-connection.js', [], keys.reader);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /UNAUTHENTICATED/);
});
