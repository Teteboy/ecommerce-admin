/*
 * Clean-package test: builds the ZIP, extracts it with the validator's CRC-checked reader, and
 * runs every script ALONE, as Agensi delivers them: copied to an empty temporary folder, with no
 * other package file next to it, under Node's permission model (reads allowed only for the
 * script and the input files; no writes, no child processes) plus a guard that blocks and records
 * any network attempt or environment-variable read. Then runs every command shown in the
 * package's usage examples and checks that the figures quoted there are the figures the scripts
 * produce. Nothing from the repository is used except the ZIP.
 *
 *   node --test agensi-skill/tests/clean-package.test.js
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildZip, extract, tmp } = require('./support/lib');

const GUARD = path.join(__dirname, 'support', 'sandbox-guard.js');
const zip = buildZip();
const pkg = extract(zip);
const inputs = tmp('skz-inputs-');
for (const f of fs.readdirSync(path.join(pkg, 'examples'))) fs.copyFileSync(path.join(pkg, 'examples', f), path.join(inputs, f));
const sample = (f) => path.join(inputs, f);

/** Runs one script alone in a sandbox. `files` are the only paths it may read besides itself. */
function runAlone(script, args, files = []) {
  const dir = tmp('skz-run-');
  const file = path.join(dir, script);
  fs.copyFileSync(path.join(pkg, 'scripts', script), file);
  const allow = [file, GUARD, ...files].map((f) => `--allow-fs-read=${f}`);
  const r = spawnSync(process.execPath, ['--permission', ...allow, '--require', GUARD, file, ...args], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, SECRET_TOKEN: 'must-not-be-read' } });
  fs.rmSync(dir, { recursive: true, force: true });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    /* reported below */
  }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
}
const assertClean = (r) => {
  assert.doesNotMatch(r.stderr, /SANDBOX-VIOLATION|ERR_ACCESS_DENIED/, r.stderr);
  assert.ok(r.json, `not JSON: ${r.stdout.slice(0, 300)} ${r.stderr.slice(0, 300)}`);
};

test('the ZIP has SKILL.md at its root and only the expected files', () => {
  const files = fs.readdirSync(pkg).sort();
  assert.deepStrictEqual(files, ['CHANGELOG.md', 'LICENSE.txt', 'README.md', 'SKILL.md', 'examples', 'references', 'scripts']);
  assert.deepStrictEqual(fs.readdirSync(path.join(pkg, 'scripts')).sort(), ['analyze-catalogue.js', 'analyze-sales.js', 'compare-periods.js', 'plan-restock.js', 'review-orders.js']);
});

test('the sandbox really blocks writes, network and environment reads (harness self-test)', () => {
  const dir = tmp('skz-bad-');
  const bad = {
    'write.js': "require('fs').writeFileSync('x.txt', 'a');",
    'env.js': "console.log(process.env.SECRET_TOKEN);",
    'net.js': "require('net').connect(9, '127.0.0.1');",
    'fetch.js': "fetch('http://127.0.0.1:9/');",
    'spawn.js': "require('child_process').execSync('echo hi');",
  };
  for (const [name, code] of Object.entries(bad)) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, code);
    const r = spawnSync(process.execPath, ['--permission', `--allow-fs-read=${file}`, `--allow-fs-read=${GUARD}`, '--require', GUARD, file], { encoding: 'utf8', env: { PATH: process.env.PATH, SECRET_TOKEN: 'x' } });
    assert.match(r.stderr, /SANDBOX-VIOLATION|ERR_ACCESS_DENIED/, `${name} was not caught`);
    assert.doesNotMatch(r.stdout, /\bx\b/, `${name} read the secret`);
  }
  assert.ok(!fs.existsSync(path.join(dir, 'x.txt')));
});

test('every script runs alone, reads only its inputs, and touches neither network nor environment', () => {
  const runs = [
    ['analyze-catalogue.js', [sample('sample-products.csv'), '--decimals', '0'], [sample('sample-products.csv')]],
    ['analyze-sales.js', [sample('sample-orders.csv'), '--last', '30', '--decimals', '0'], [sample('sample-orders.csv')]],
    ['compare-periods.js', [sample('sample-orders.csv'), '--last', '30', '--decimals', '0'], [sample('sample-orders.csv')]],
    ['review-orders.js', [sample('sample-orders.csv'), '--decimals', '0'], [sample('sample-orders.csv')]],
    ['plan-restock.js', ['--products', sample('sample-products.csv'), '--sales', sample('sample-orders.csv'), '--decimals', '0'], [sample('sample-products.csv'), sample('sample-orders.csv')]],
  ];
  for (const [script, args, files] of runs) {
    const r = runAlone(script, args, files);
    assertClean(r);
    assert.strictEqual(r.status, 0, `${script}: ${r.stdout.slice(0, 400)}`);
    assert.strictEqual(r.json.ok, true, script);
    assert.match(r.json.note, /Nothing was changed|No order, payment or stock was changed|No purchase order was placed/);
    // A script must not be able to read a file it was not given.
    const other = runAlone(script, script === 'plan-restock.js' ? ['--products', path.join(pkg, 'SKILL.md'), '--sales', path.join(pkg, 'SKILL.md')] : [path.join(pkg, 'SKILL.md')], []);
    assert.notStrictEqual(other.json && other.json.ok, true, `${script} read a file outside its allow-list`);
  }
});

test('every command shown in references/usage-examples.md runs on the samples and succeeds', () => {
  const md = fs.readFileSync(path.join(pkg, 'references', 'usage-examples.md'), 'utf8');
  const commands = [...md.matchAll(/`node ([a-z-]+\.js)([^`]*)`/g)].map((m) => [m[1], m[2].replace(/\s+/g, ' ').trim()]);
  assert.ok(commands.length >= 5, 'expected the examples to show their commands');
  for (const [script, rest] of commands) {
    if (/[<…]/.test(rest)) continue; // a pattern such as --period <1st>:<today>, not a command
    const args = rest.split(' ').filter(Boolean).map((a) => (/^sample-[a-z]+\.csv$/.test(a) ? sample(a) : a));
    const files = args.filter((a) => a.startsWith(inputs));
    const r = runAlone(script, args, files);
    assertClean(r);
    assert.strictEqual(r.json.ok, true, `${script} ${rest}: ${r.stdout.slice(0, 300)}`);
  }
});

test('the figures quoted in the usage examples are the figures the scripts produce', () => {
  const md = fs.readFileSync(path.join(pkg, 'references', 'usage-examples.md'), 'utf8');
  const n = (v) => String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const has = (v, what) => assert.ok(md.includes(n(v)), `usage-examples.md should show ${what} = ${n(v)}`);

  const cat = runAlone('analyze-catalogue.js', [sample('sample-products.csv'), '--decimals', '0'], [sample('sample-products.csv')]).json;
  assert.strictEqual(cat.outOfStock.total, 2);
  assert.strictEqual(cat.lowStock.total, 5);
  assert.deepStrictEqual(cat.outOfStock.items.map((p) => p.sku), ['HUI-1', 'LIN-M']);
  assert.deepStrictEqual(cat.lowStock.items.map((p) => [p.sku, p.stock]), [['RIZ-25B', 2], ['JUS-1', 3], ['RIZ-25', 6], ['GAZ-6', 4], ['SUC-1', 10]]);
  assert.strictEqual(cat.summary.problems.errors, 5);

  const sales = runAlone('analyze-sales.js', [sample('sample-orders.csv'), '--last', '30', '--as-of', '2026-12-09', '--group', 'week', '--decimals', '0'], [sample('sample-orders.csv')]).json;
  const t = sales.period.totals[0];
  has(t.revenue, '30-day revenue');
  has(t.averageOrderValue, 'average order value');
  assert.ok(md.includes(`**${t.orders} orders**`));
  assert.ok(md.includes(`${t.units} units, ${sales.period.customers} customers`));
  assert.deepStrictEqual(sales.period.topProductsByRevenue.slice(0, 5).map((p) => p.revenue), [129500, 43200, 40600, 39000, 33600]);

  const cmp = runAlone('compare-periods.js', [sample('sample-orders.csv'), '--period', '2026-11-01:2026-11-30', '--against', '2026-10-01:2026-10-31', '--decimals', '0'], [sample('sample-orders.csv')]).json;
  has(cmp.period.totals[0].revenue, 'November revenue');
  has(cmp.against.totals[0].revenue, 'October revenue');
  has(cmp.change[0].revenue, 'revenue change');
  assert.ok(md.includes(`+${cmp.change[0].revenuePercent} %`));
  assert.ok(md.includes(`+${cmp.change[0].revenuePerDayPercent} %`));
  assert.deepStrictEqual(cmp.products.rose.slice(0, 3).map((p) => p.change), [55500, 34800, 26000]);
  assert.deepStrictEqual(cmp.products.fell.slice(0, 3).map((p) => p.change), [-11700, -9750, -7000]);

  const rev = runAlone('review-orders.js', [sample('sample-orders.csv'), '--decimals', '0'], [sample('sample-orders.csv')]).json;
  assert.ok(md.includes(`**${rev.openOrders.count} open orders**`));
  has(rev.openOrders.totals[0].value, 'open order value');
  assert.ok(md.includes(`**${rev.waitingTooLong.count}** have been waiting`));
  assert.deepStrictEqual(rev.openOrders.oldest.slice(0, 3).map((x) => x.order), ['CMD-1148', 'CMD-1150', 'CMD-1151']);

  const plan = runAlone('plan-restock.js', ['--products', sample('sample-products.csv'), '--sales', sample('sample-orders.csv'), '--decimals', '0'], [sample('sample-products.csv'), sample('sample-orders.csv')]).json;
  assert.ok(md.includes(`**${plan.summary.toOrder} products**`));
  has(plan.summary.estimatedCost, 'estimated reorder cost');
  assert.ok(md.includes(`for the ${plan.summary.productsInEstimatedCost} products with a cost`));
  assert.deepStrictEqual(plan.plan.slice(0, 5).map((r) => [r.sku, r.suggestedOrderQuantity]), [['HUI-1', 25], ['LIN-M', 14], ['BOU-6', 15], ['JUS-1', 8], ['RIZ-25', 5]]);
  assert.strictEqual(plan.plan.filter((r) => r.soldInWindow === 0).length, 2, 'the example says 2 active products have no recent sales');
});
