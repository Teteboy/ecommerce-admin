#!/usr/bin/env node
/*
 * SCHEMACKOZO E-Commerce Manager AI skill: call-api.js
 *
 * Sends one request to the store's AI API and prints the JSON answer. It exists so an agent can
 * call the API without putting the key on a command line (where it would appear in shell history
 * and process lists): the key is read from SCHEMACKOZO_API_KEY and never printed.
 *
 * Network access: only to the address in SCHEMACKOZO_API_URL (the user's own store). Paths are
 * always relative to that address; full URLs, "..", and redirects are refused, so the key cannot
 * be sent anywhere else.
 *
 * Usage:
 *   node call-api.js GET /products --query search=shirt --query limit=5
 *   node call-api.js GET /orders/ORD-20261209-1A2B3C4D
 *   node call-api.js PATCH /orders/ORD-20261209-1A2B3C4D/status --data '{"status":"shipped","expectedCurrentStatus":"processing"}'
 *   node call-api.js POST /products --data '{"name":"Blue shirt","sku":"SH-BLUE-M","price":15000}' --idempotency-key auto
 *
 * Options:
 *   --query name=value         add a query parameter (repeatable; the value is URL-encoded)
 *   --data '<json>'            JSON request body (POST, PATCH)
 *   --idempotency-key <value>  send an Idempotency-Key header; "auto" creates a new random one.
 *                              The key used is printed to stderr: reuse the SAME value to retry a
 *                              request whose outcome is unknown (e.g. after a timeout).
 *   --raw                      print the response body as received (e.g. CSV reports)
 *
 * Output: the response JSON on stdout. Exit 0 on success; 1 for wrong usage or configuration;
 * 2 when the store answered with an error (the error JSON is still printed); 3 when the store
 * could not be reached or gave no answer in time.
 *
 * Requires Node.js 18 or later (built-in fetch and crypto). Reads no files.
 */
'use strict';

// Most useful description of a network failure ("ECONNREFUSED", "ENOTFOUND", certificate errors...).
function networkReason(err) {
  const cause = err && err.cause;
  const nested = cause && Array.isArray(cause.errors) && cause.errors[0];
  return (cause && (cause.code || cause.message)) || (nested && (nested.code || nested.message)) || (err && err.message) || 'unknown error';
}

const crypto = require('crypto');

const KEY_PATTERN = /^skz_[0-9a-f]{12}_[A-Za-z0-9_-]{43}$/;
const METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);
const TIMEOUT_MS = 30000;

function usage(message) {
  if (message) console.error(`Error: ${message}`);
  console.error('Usage: node call-api.js <GET|POST|PATCH|DELETE> </path> [--query name=value]... [--data <json>] [--idempotency-key <value|auto>] [--raw]');
  process.exit(1);
}

function parseArgs(argv) {
  const [method, path, ...rest] = argv;
  if (!method || !path) usage('method and path are required.');
  const opts = { method: method.toUpperCase(), path, query: [], data: undefined, idempotencyKey: undefined, raw: false };
  if (!METHODS.has(opts.method)) usage(`unsupported method "${method}".`);
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    const value = rest[i + 1];
    if (flag === '--raw') {
      opts.raw = true;
    } else if (flag === '--query') {
      if (!value || !value.includes('=')) usage('--query needs name=value.');
      const at = value.indexOf('=');
      opts.query.push([value.slice(0, at), value.slice(at + 1)]);
      i++;
    } else if (flag === '--data') {
      if (value === undefined) usage('--data needs a JSON value.');
      try {
        opts.data = JSON.parse(value);
      } catch {
        usage('--data is not valid JSON.');
      }
      i++;
    } else if (flag === '--idempotency-key') {
      if (!value) usage('--idempotency-key needs a value or "auto".');
      opts.idempotencyKey = value === 'auto' ? crypto.randomUUID() : value;
      if (opts.idempotencyKey.length < 8 || opts.idempotencyKey.length > 255) usage('the idempotency key must be 8 to 255 characters.');
      i++;
    } else {
      usage(`unknown option "${flag}".`);
    }
  }
  return opts;
}

function readConfig() {
  const rawUrl = (process.env.SCHEMACKOZO_API_URL || '').trim();
  const key = (process.env.SCHEMACKOZO_API_KEY || '').trim();
  if (!rawUrl || !key) usage('SCHEMACKOZO_API_URL and SCHEMACKOZO_API_KEY must be set (see check-configuration.js).');
  let base;
  try {
    base = new URL(rawUrl);
  } catch {
    usage('SCHEMACKOZO_API_URL is not a valid address.');
  }
  const allowHttp = /^(1|true|yes)$/i.test(process.env.SCHEMACKOZO_ALLOW_HTTP || '');
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && allowHttp)) usage('SCHEMACKOZO_API_URL must use https://.');
  if (base.username || base.password || base.search || base.hash) usage('SCHEMACKOZO_API_URL must be a plain address.');
  if (!KEY_PATTERN.test(key)) usage('SCHEMACKOZO_API_KEY does not have the expected format.');
  base.pathname = base.pathname.replace(/\/+$/, '');
  return { base, key };
}

// Builds the request URL and guarantees it stays under SCHEMACKOZO_API_URL.
function buildUrl(base, path, query) {
  if (!path.startsWith('/') || path.startsWith('//')) usage('the path must start with a single "/", e.g. /products (it is relative to SCHEMACKOZO_API_URL).');
  if (/[?#\\]|%2e|%2f|\.\./i.test(path) || /^\/[a-z][a-z0-9+.-]*:/i.test(path)) usage('the path must be a plain API path; put parameters in --query.');
  const url = new URL(base.href);
  url.pathname = `${base.pathname}${path}`;
  for (const [name, value] of query) url.searchParams.append(name, value);
  if (url.origin !== base.origin || !url.pathname.startsWith(`${base.pathname}/`)) usage('the path leaves the API address; refused.');
  return url;
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 18) usage(`Node.js ${process.versions.node} is too old; 18 or later is required.`);
  const opts = parseArgs(process.argv.slice(2));
  const config = readConfig();
  const url = buildUrl(config.base, opts.path, opts.query);
  if (opts.data !== undefined && (opts.method === 'GET' || opts.method === 'DELETE')) usage(`${opts.method} requests take no --data; use --query.`);

  const headers = { Authorization: `Bearer ${config.key}`, Accept: 'application/json, text/csv', 'User-Agent': 'schemackozo-skill/1.0 call-api' };
  if (opts.data !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.idempotencyKey) {
    headers['Idempotency-Key'] = opts.idempotencyKey;
    console.error(`Idempotency-Key: ${opts.idempotencyKey}`);
  }

  let res;
  try {
    res = await fetch(url, {
      method: opts.method,
      headers,
      body: opts.data !== undefined ? JSON.stringify(opts.data) : undefined,
      redirect: 'error', // a redirect could carry the key elsewhere
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err && err.name === 'TimeoutError' ? `no answer within ${TIMEOUT_MS / 1000} s` : networkReason(err);
    console.error(`Could not complete the request to ${config.base.origin}: ${reason}.`);
    if (opts.method !== 'GET') console.error('The change may or may not have been applied. Check its result with a GET before retrying, or retry with the same Idempotency-Key.');
    process.exit(3);
  }

  const text = await res.text();
  if (res.headers.get('idempotent-replayed') === 'true') console.error('Idempotent-Replayed: true (the first answer to this request was returned; nothing was applied twice)');
  const rate = /remaining=(\d+)/.exec(res.headers.get('ratelimit') || '');
  if (rate && Number(rate[1]) < 10) console.error(`Rate limit nearly reached: ${rate[1]} requests left this minute`);

  if (opts.raw || !(res.headers.get('content-type') || '').includes('application/json')) {
    process.stdout.write(text);
    if (!text.endsWith('\n')) process.stdout.write('\n');
  } else {
    try {
      console.log(JSON.stringify(JSON.parse(text), null, 2));
    } catch {
      process.stdout.write(`${text}\n`);
    }
  }
  if (!res.ok) process.exitCode = 2;
}

main().catch((err) => {
  console.error(`Unexpected error: ${err && err.message ? err.message : String(err)}`);
  process.exit(3);
});
