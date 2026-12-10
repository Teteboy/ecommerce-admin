/*
 * Test support (not shipped). Loaded with `node --require` before a skill script, under Node's
 * permission model (which already blocks file writes and child processes). It blocks and records
 * every network attempt and every environment-variable read, so a test can prove a script does
 * neither. Violations are written to stderr as lines starting with "SANDBOX-VIOLATION".
 */
'use strict';
const report = (what) => {
  process.stderr.write(`SANDBOX-VIOLATION ${what}\n`);
  throw new Error(`sandbox: ${what} is not allowed`);
};
const mods = Object.fromEntries(['net', 'tls', 'http', 'https', 'http2', 'dgram', 'dns'].map((m) => [m, require(m)]));
for (const [mod, m] of Object.entries(mods)) {
  for (const fn of ['connect', 'createConnection', 'request', 'get', 'createSocket', 'lookup', 'resolve']) {
    if (typeof m[fn] === 'function') m[fn] = () => report(`${mod}.${fn}`);
  }
}
const net = require('net');
net.Socket.prototype.connect = () => report('net.Socket.connect');
globalThis.fetch = () => report('fetch');
globalThis.WebSocket = function WebSocket() { report('WebSocket'); };
const realEnv = process.env;
process.env = new Proxy({}, {
  get(_, key) {
    if (typeof key === 'symbol' || /^(?:NODE_|FORCE_COLOR|NO_COLOR|TERM)/.test(key)) return realEnv[key];
    process.stderr.write(`SANDBOX-VIOLATION env:${String(key)}\n`);
    return undefined;
  },
  has: (_, key) => (process.stderr.write(`SANDBOX-VIOLATION env-has:${String(key)}\n`), false),
  ownKeys: () => (process.stderr.write('SANDBOX-VIOLATION env-list\n'), []),
});
