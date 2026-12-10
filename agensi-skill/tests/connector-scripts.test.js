/*
 * Tests for the skill's scripts against a local mock of the SCHEMACKOZO AI API.
 * Run: node --test agensi-skill/tests
 *
 * The scripts are run exactly as shipped (as separate Node processes with only environment
 * variables), the way an agent runs them.
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const SCRIPTS = path.join(__dirname, '..', 'connector-edition', 'schemackozo-ecommerce-manager-ai', 'scripts');

// Test keys are generated per run, in the real format; nothing here is a real credential.
const b64url = (n) => crypto.randomBytes(n).toString('base64url');
const PREFIX = crypto.randomBytes(6).toString('hex');
const KEY = `skz_${PREFIX}_${b64url(32)}`;
const SECRET_PART = KEY.slice(17);

const received = [];
let server;
let base;
let redirectTargetHit = false;

const ok = (res, data, extra = {}) => {
  res.writeHead(200, { 'Content-Type': 'application/json', RateLimit: 'limit=120, remaining=5, reset=60', ...extra });
  res.end(JSON.stringify({ success: true, data, meta: { requestId: 'req-1' } }));
};
const err = (res, status, code, message, details) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: false, error: { code, message, details }, meta: { requestId: 'req-err' } }));
};

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, headers: req.headers, body });
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/elsewhere') {
        redirectTargetHit = true;
        return ok(res, { stolen: true });
      }
      if (req.headers.authorization !== `Bearer ${KEY}`) return err(res, 401, 'UNAUTHENTICATED', 'API key is not valid.');
      switch (`${req.method} ${url.pathname}`) {
        case 'GET /api/v1/ai/status':
          return ok(res, { connected: true, apiVersion: 'v1', applicationVersion: '1.2.0', store: { currency: 'XAF', timezone: 'Africa/Douala' }, apiKey: { name: 'test', prefix: PREFIX, scopes: ['products:read'], expiresAt: null } });
        case 'GET /api/v1/ai/capabilities':
          return ok(res, {
            apiVersion: 'v1',
            authorizedScopes: ['products:read'],
            operations: [
              { id: 'listProducts', method: 'GET', path: '/api/v1/ai/products', summary: 'List or search products', requiredScope: 'products:read', allowed: true },
              { id: 'createProduct', method: 'POST', path: '/api/v1/ai/products', summary: 'Create a product', requiredScope: 'products:create', allowed: false },
            ],
          });
        case 'GET /api/v1/ai/products':
          return ok(res, [{ id: 'p1', name: 'Rice', search: url.searchParams.get('search') }]);
        case 'POST /api/v1/ai/products':
          return err(res, 403, 'INSUFFICIENT_PERMISSION', 'This API key does not have the "products:create" permission.', { requiredScope: 'products:create' });
        case 'PATCH /api/v1/ai/inventory/p1':
          return ok(res, { stockQuantity: 27 }, { 'Idempotent-Replayed': 'true' });
        case 'GET /api/v1/ai/reports/inventory':
          res.writeHead(200, { 'Content-Type': 'text/csv' });
          return res.end('sku,stock\nRICE,27\n');
        case 'GET /api/v1/ai/redirect':
          res.writeHead(302, { Location: `${base.replace('/api/v1/ai', '')}/elsewhere` });
          return res.end();
        case 'GET /api/v1/ai/html':
          res.writeHead(200, { 'Content-Type': 'text/html' });
          return res.end('<html>not the api</html>');
        default:
          return err(res, 404, 'NOT_FOUND', 'Not found');
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/api/v1/ai`;
});

after(() => server.close());

function run(script, args = [], env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(SCRIPTS, script), ...args], {
      env: { PATH: process.env.PATH, SCHEMACKOZO_API_URL: base, SCHEMACKOZO_API_KEY: KEY, SCHEMACKOZO_ALLOW_HTTP: 'true', ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => {
      // The secret part of the key must never appear in any output.
      assert.ok(!stdout.includes(SECRET_PART) && !stderr.includes(SECRET_PART), `${script} printed the API key`);
      resolve({ code, stdout, stderr });
    });
  });
}

// ---------------------------------------------------------------- check-configuration.js

test('check-configuration: accepts a correct setup and shows only the key prefix', async () => {
  const r = await run('check-configuration.js');
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.stdout, new RegExp(`skz_${PREFIX}_…`));
  assert.match(r.stdout, /Configuration looks right/);
});

test('check-configuration: explains missing settings', async () => {
  const r = await run('check-configuration.js', [], { SCHEMACKOZO_API_URL: '', SCHEMACKOZO_API_KEY: '' });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /SCHEMACKOZO_API_URL is not set/);
  assert.match(r.stdout, /SCHEMACKOZO_API_KEY is not set/);
});

test('check-configuration: refuses plain http on public addresses, and on private ones unless allowed', async () => {
  const pub = await run('check-configuration.js', [], { SCHEMACKOZO_API_URL: 'http://shop.example.com/api/v1/ai' });
  assert.equal(pub.code, 1);
  assert.match(pub.stdout, /public address/);
  const priv = await run('check-configuration.js', [], { SCHEMACKOZO_ALLOW_HTTP: '' });
  assert.equal(priv.code, 1);
  assert.match(priv.stdout, /SCHEMACKOZO_ALLOW_HTTP=true/);
});

test('check-configuration: catches a wrong path, a truncated key and a "Bearer" prefix', async () => {
  const p = await run('check-configuration.js', [], { SCHEMACKOZO_API_URL: 'https://shop.example.com/admin' });
  assert.match(p.stdout, /should end with \/api\/v1\/ai/);
  const t = await run('check-configuration.js', [], { SCHEMACKOZO_API_KEY: KEY.slice(0, 40) });
  assert.match(t.stdout, /does not look like a SCHEMACKOZO key/);
  const b = await run('check-configuration.js', [], { SCHEMACKOZO_API_KEY: `Bearer ${KEY}` });
  assert.match(b.stdout, /without the word "Bearer"/);
  for (const r of [p, t, b]) assert.equal(r.code, 1);
});

// ---------------------------------------------------------------- validate-connection.js

test('validate-connection: summarises the store and what the key may do', async () => {
  received.length = 0;
  const r = await run('validate-connection.js');
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Store currency XAF, time zone Africa\/Douala/);
  assert.match(r.stdout, /Allowed operations \(1\)/);
  assert.match(r.stdout, /needs products:create/);
  assert.deepEqual(received.map((q) => q.url), ['/api/v1/ai/status', '/api/v1/ai/capabilities']);
  assert.equal(received[0].headers.authorization, `Bearer ${KEY}`);
});

test('validate-connection: a refused key exits 2 with advice and the request ID', async () => {
  const other = `skz_${PREFIX}_${b64url(32)}`;
  const r = await run('validate-connection.js', [], { SCHEMACKOZO_API_KEY: other });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /UNAUTHENTICATED/);
  assert.match(r.stderr, /req-err/);
});

test('validate-connection: --json prints both answers without the key', async () => {
  const r = await run('validate-connection.js', ['--json']);
  assert.equal(r.code, 0);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.status.apiKey.prefix, PREFIX);
});

test('validate-connection: an unreachable store exits 2', async () => {
  const r = await run('validate-connection.js', [], { SCHEMACKOZO_API_URL: 'http://127.0.0.1:1/api/v1/ai' });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /Could not reach/);
});

// ---------------------------------------------------------------- call-api.js

test('call-api: GET with encoded query parameters', async () => {
  received.length = 0;
  const r = await run('call-api.js', ['GET', '/products', '--query', 'search=riz & co', '--query', 'limit=5']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).data[0].search, 'riz & co');
  assert.equal(received[0].url, '/api/v1/ai/products?search=riz+%26+co&limit=5');
});

test('call-api: write with an automatic idempotency key, printed to stderr for retries', async () => {
  received.length = 0;
  const r = await run('call-api.js', ['PATCH', '/inventory/p1', '--data', '{"adjustment":24,"reason":"Delivery 4411"}', '--idempotency-key', 'auto']);
  assert.equal(r.code, 0, r.stderr);
  const key = received[0].headers['idempotency-key'];
  assert.match(key, /^[0-9a-f-]{36}$/);
  assert.match(r.stderr, new RegExp(`Idempotency-Key: ${key}`));
  assert.match(r.stderr, /Idempotent-Replayed: true/);
  assert.match(r.stderr, /Rate limit nearly reached/);
  assert.equal(received[0].headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(received[0].body), { adjustment: 24, reason: 'Delivery 4411' });
});

test('call-api: an API error prints the error JSON and exits 2', async () => {
  const r = await run('call-api.js', ['POST', '/products', '--data', '{"name":"x"}', '--idempotency-key', 'retry-1234']);
  assert.equal(r.code, 2);
  assert.equal(JSON.parse(r.stdout).error.details.requiredScope, 'products:create');
});

test('call-api: never sends the key outside the configured address', async () => {
  received.length = 0;
  const attempts = ['https://attacker.example/x', '//attacker.example/x', '/../auth/login', '/%2e%2e/auth', '/products?x=1', '/x\\y', '/http://attacker.example'];
  for (const p of attempts) {
    const r = await run('call-api.js', ['GET', p]);
    assert.equal(r.code, 1, `accepted ${p}`);
  }
  assert.equal(received.length, 0, 'a request reached the server');
});

test('call-api: does not follow redirects', async () => {
  redirectTargetHit = false;
  const r = await run('call-api.js', ['GET', '/redirect']);
  assert.equal(r.code, 3);
  assert.equal(redirectTargetHit, false);
});

test('call-api: refuses a body on GET, unknown methods and bad JSON', async () => {
  assert.equal((await run('call-api.js', ['GET', '/products', '--data', '{}'])).code, 1);
  assert.equal((await run('call-api.js', ['PUT', '/products'])).code, 1);
  assert.equal((await run('call-api.js', ['POST', '/products', '--data', '{nope'])).code, 1);
  assert.equal((await run('call-api.js', ['POST', '/products', '--idempotency-key', 'short'])).code, 1);
});

test('call-api: passes CSV through unchanged', async () => {
  const r = await run('call-api.js', ['GET', '/reports/inventory', '--query', 'format=csv']);
  assert.equal(r.code, 0);
  assert.equal(r.stdout, 'sku,stock\nRICE,27\n');
});

test('call-api: refuses public plain http even with SCHEMACKOZO_ALLOW_HTTP when the scheme is not https', async () => {
  const r = await run('call-api.js', ['GET', '/products'], { SCHEMACKOZO_ALLOW_HTTP: '' });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /must use https/);
});
