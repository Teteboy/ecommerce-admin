#!/usr/bin/env node
/*
 * SCHEMACKOZO E-Commerce Manager AI skill: check-configuration.js
 *
 * Checks the two settings the skill needs, WITHOUT contacting any server:
 *   SCHEMACKOZO_API_URL  the store's AI API address, e.g. https://shop.example.com/api/v1/ai
 *   SCHEMACKOZO_API_KEY  the API key created in the store dashboard (AI integration page)
 *
 * The key is never printed. Only its public prefix (also shown in the dashboard) is displayed.
 *
 * Usage:   node check-configuration.js
 * Exit:    0 = configuration looks right, 1 = something must be fixed (explained in the output)
 *
 * Requires Node.js 18 or later. Uses only built-in modules. Reads no files and opens no
 * network connections.
 */
'use strict';

// Key format issued by the store: "skz_" + 12 hex characters (public prefix) + "_" + 43 base64url
// characters (secret). Checked locally so that a truncated or mistyped key is caught early.
const KEY_PATTERN = /^skz_([0-9a-f]{12})_[A-Za-z0-9_-]{43}$/;

// Plain HTTP is accepted only for addresses that never leave this machine or a private network,
// and only when the user says so explicitly (SCHEMACKOZO_ALLOW_HTTP=true).
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function isPrivateHost(hostname) {
  if (LOCAL_HOSTS.has(hostname)) return true;
  return /^10\./.test(hostname) || /^192\.168\./.test(hostname) || /^172\.(1[6-9]|2\d|3[01])\./.test(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal');
}

const problems = [];
const notes = [];

function checkUrl(raw) {
  if (!raw) {
    problems.push('SCHEMACKOZO_API_URL is not set. Copy it from the "API address" panel of the AI integration page in your store dashboard.');
    return;
  }
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    problems.push('SCHEMACKOZO_API_URL is not a valid address. Expected something like https://shop.example.com/api/v1/ai');
    return;
  }
  if (url.username || url.password) problems.push('SCHEMACKOZO_API_URL must not contain a user name or password.');
  if (url.search || url.hash) problems.push('SCHEMACKOZO_API_URL must not contain "?" or "#" parts.');
  const allowHttp = /^(1|true|yes)$/i.test(process.env.SCHEMACKOZO_ALLOW_HTTP || '');
  if (url.protocol === 'http:') {
    if (!isPrivateHost(url.hostname)) {
      problems.push('SCHEMACKOZO_API_URL uses plain http:// on a public address. Use https:// so the API key is encrypted in transit.');
    } else if (!allowHttp) {
      problems.push('SCHEMACKOZO_API_URL uses plain http://. This is only acceptable on this machine or a private network; set SCHEMACKOZO_ALLOW_HTTP=true to confirm, or use https://.');
    } else {
      notes.push('Plain http:// accepted for a local or private address because SCHEMACKOZO_ALLOW_HTTP=true.');
    }
  } else if (url.protocol !== 'https:') {
    problems.push('SCHEMACKOZO_API_URL must start with https://');
  }
  const path = url.pathname.replace(/\/+$/, '');
  if (!path.endsWith('/api/v1/ai')) {
    problems.push(`SCHEMACKOZO_API_URL should end with /api/v1/ai (found path "${path || '/'}"). Example: ${url.origin}/api/v1/ai`);
  }
  notes.push(`API address: ${url.origin}${path}`);
}

function checkKey(raw) {
  if (!raw) {
    problems.push('SCHEMACKOZO_API_KEY is not set. Ask a store administrator to create a key on the AI integration page; it is shown once.');
    return;
  }
  const key = raw.trim();
  if (key !== raw) notes.push('SCHEMACKOZO_API_KEY has spaces or line breaks around it; remove them in your configuration.');
  if (/^Bearer\s/i.test(key)) {
    problems.push('SCHEMACKOZO_API_KEY must contain only the key, without the word "Bearer".');
    return;
  }
  const match = KEY_PATTERN.exec(key);
  if (!match) {
    problems.push('SCHEMACKOZO_API_KEY does not look like a SCHEMACKOZO key (it should start with "skz_" and be 61 characters long). It may be incomplete; copy it again or ask for a new key.');
    return;
  }
  notes.push(`API key: skz_${match[1]}_… (prefix shown; the rest is kept secret)`);
}

function main() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 18) problems.push(`Node.js ${process.versions.node} is too old; version 18 or later is required.`);

  checkUrl(process.env.SCHEMACKOZO_API_URL);
  checkKey(process.env.SCHEMACKOZO_API_KEY);

  for (const n of notes) console.log(`- ${n}`);
  if (problems.length) {
    console.log('\nConfiguration problems:');
    for (const p of problems) console.log(`  ✗ ${p}`);
    process.exitCode = 1;
    return;
  }
  console.log('\nConfiguration looks right. Next: node validate-connection.js');
}

main();
