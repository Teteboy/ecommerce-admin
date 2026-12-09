#!/usr/bin/env node
/*
 * SCHEMACKOZO E-Commerce Manager AI skill: validate-connection.js
 *
 * Connects to the store's AI API and reports what this API key may do:
 *   1. GET {SCHEMACKOZO_API_URL}/status        store currency and time zone, key name, scopes, expiry
 *   2. GET {SCHEMACKOZO_API_URL}/capabilities  every operation and whether this key may call it
 *
 * Network access: only to the address in SCHEMACKOZO_API_URL (the user's own store). The key is
 * sent only in the Authorization header of these two requests and is never printed or logged.
 *
 * Usage:   node validate-connection.js            readable summary
 *          node validate-connection.js --json     the two responses as JSON (key not included)
 * Exit:    0 = connected, 1 = configuration problem, 2 = the store refused or could not be reached
 *
 * Requires Node.js 18 or later (built-in fetch). Uses only built-in modules; reads no files.
 */
'use strict';

// Most useful description of a network failure ("ECONNREFUSED", "ENOTFOUND", certificate errors...).
function networkReason(err) {
  const cause = err && err.cause;
  const nested = cause && Array.isArray(cause.errors) && cause.errors[0];
  return (cause && (cause.code || cause.message)) || (nested && (nested.code || nested.message)) || (err && err.message) || 'unknown error';
}

const KEY_PATTERN = /^skz_([0-9a-f]{12})_[A-Za-z0-9_-]{43}$/;
const TIMEOUT_MS = 15000;

// Plain-language advice for the error codes the API returns.
const ADVICE = {
  UNAUTHENTICATED: 'The key was refused: it may be revoked, expired, mistyped, or used from an address it is not allowed from. Ask a store administrator to check it on the AI integration page.',
  INSUFFICIENT_PERMISSION: 'The key is valid but lacks the permission for this request.',
  RATE_LIMITED: 'Too many requests for this key. Wait a minute and try again.',
  NOT_FOUND: 'The address was reached but the API was not found there. Check that SCHEMACKOZO_API_URL ends with /api/v1/ai.',
  INTERNAL_ERROR: 'The store reported an internal error. Try again later; if it persists, the store administrator should check the server logs.',
};

function fail(code, message) {
  console.error(message);
  process.exit(code);
}

function readConfig() {
  const rawUrl = (process.env.SCHEMACKOZO_API_URL || '').trim();
  const key = (process.env.SCHEMACKOZO_API_KEY || '').trim();
  if (!rawUrl || !key) fail(1, 'SCHEMACKOZO_API_URL and SCHEMACKOZO_API_KEY must both be set. Run check-configuration.js for details.');
  let base;
  try {
    base = new URL(rawUrl);
  } catch {
    fail(1, 'SCHEMACKOZO_API_URL is not a valid address. Run check-configuration.js for details.');
  }
  const allowHttp = /^(1|true|yes)$/i.test(process.env.SCHEMACKOZO_ALLOW_HTTP || '');
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && allowHttp)) {
    fail(1, 'SCHEMACKOZO_API_URL must use https:// (plain http:// only with SCHEMACKOZO_ALLOW_HTTP=true on a private network).');
  }
  if (base.username || base.password || base.search || base.hash) fail(1, 'SCHEMACKOZO_API_URL must be a plain address without credentials, "?" or "#".');
  if (!KEY_PATTERN.test(key)) fail(1, 'SCHEMACKOZO_API_KEY does not have the expected format. Run check-configuration.js for details.');
  base.pathname = base.pathname.replace(/\/+$/, '');
  return { base, key };
}

async function get(config, path) {
  const url = new URL(config.base.href);
  url.pathname = `${config.base.pathname}${path}`;
  let res;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${config.key}`, Accept: 'application/json', 'User-Agent': 'schemackozo-skill/1.0 validate-connection' },
      redirect: 'error', // never follow a redirect: it could carry the key to another address
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err && err.name === 'TimeoutError' ? `no answer within ${TIMEOUT_MS / 1000} s` : networkReason(err);
    fail(2, `Could not reach ${config.base.origin} (${reason}). Check the address, the server, and this machine's network access.`);
  }
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    fail(2, `${config.base.origin} answered ${res.status} with something that is not the SCHEMACKOZO API. Check SCHEMACKOZO_API_URL.`);
  }
  if (!res.ok || !body.success) {
    const code = (body.error && body.error.code) || `HTTP_${res.status}`;
    const message = (body.error && body.error.message) || body.message || '';
    const requestId = (body.meta && body.meta.requestId) || res.headers.get('x-request-id') || 'n/a';
    fail(2, `The store refused ${path}: ${code}${message ? ` (${message})` : ''}.\n${ADVICE[code] || ''}\nRequest ID for the administrator: ${requestId}`);
  }
  return body.data;
}

async function main() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 18) fail(1, `Node.js ${process.versions.node} is too old; version 18 or later is required.`);
  const config = readConfig();
  const status = await get(config, '/status');
  const capabilities = await get(config, '/capabilities');

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ status, capabilities }, null, 2));
    return;
  }

  const allowed = capabilities.operations.filter((o) => o.allowed);
  const denied = capabilities.operations.filter((o) => !o.allowed);
  console.log(`Connected to ${config.base.origin} (API ${status.apiVersion}, application ${status.applicationVersion}).`);
  console.log(`Store currency ${status.store.currency}, time zone ${status.store.timezone}.`);
  console.log(`Key "${status.apiKey.name}" (skz_${status.apiKey.prefix}_…), ${status.apiKey.expiresAt ? `expires ${status.apiKey.expiresAt}` : 'no expiry date'}.`);
  console.log(`Permissions: ${status.apiKey.scopes.join(', ')}`);
  console.log(`\nAllowed operations (${allowed.length}):`);
  for (const o of allowed) console.log(`  ${o.method.padEnd(6)} ${o.path.replace(/^\/api\/v1\/ai/, '')}  ${o.summary}`);
  if (denied.length) {
    console.log(`\nNot allowed with this key (${denied.length}); an administrator can issue a key with more permissions:`);
    for (const o of denied) console.log(`  ${o.method.padEnd(6)} ${o.path.replace(/^\/api\/v1\/ai/, '')}  needs ${o.requiredScope}`);
  }
}

main().catch((err) => fail(2, `Unexpected error: ${err && err.message ? err.message : String(err)}`));
