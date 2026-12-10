#!/usr/bin/env node
/*
 * SCHEMACKOZO E-Commerce Manager AI: catalogue and stock check of ONE product export (CSV/JSON).
 * Prints JSON: stock value, out-of-stock and low-stock products, margins, and catalogue problems
 * (duplicate SKUs, missing or invalid prices, prices below cost, negative stock...). Read-only:
 * changes nothing, writes no file, reads no environment variable, uses no network.
 *
 *   node analyze-catalogue.js products.csv [--low-stock 5] [--min-margin 10] [--decimals 2]
 *        [--currency XAF] [--decimal-mark ,|.] [--top 20]
 * --low-stock: alert level when the file has none. --decimals: 0 for XAF, XOF, JPY.
 * Exit 0: report printed. Exit 2: unusable input or option (JSON error printed).
 */
'use strict';

// ==== BEGIN SHARED INPUT BLOCK ====================================================================
// Same code in each script (Agensi runs every script alone). Reads only files named on the command
// line; writes nothing; no environment variables; no network.
const fs = require('fs');

class InputError extends Error {
  constructor(code, message, details) {
    super(message);
    Object.assign(this, { code, details });
  }
}

function parseArgs(argv, spec) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      out._.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    const key = eq < 0 ? a.slice(2) : a.slice(2, eq);
    const type = Object.prototype.hasOwnProperty.call(spec, key) ? spec[key] : null;
    if (!type) throw new InputError('UNKNOWN_OPTION', `Unknown option --${key}. Run with --help.`);
    let v = type === 'boolean' ? (eq < 0 ? true : a.slice(eq + 1) !== 'false') : eq < 0 ? argv[++i] : a.slice(eq + 1);
    if (type !== 'boolean' && (v === undefined || v === '')) throw new InputError('MISSING_VALUE', `--${key} needs a value.`);
    if (type === 'number') {
      v = Number(v);
      if (!Number.isFinite(v) || v < 0) throw new InputError('BAD_OPTION', `--${key} must be a positive number.`);
    }
    out[key] = v;
  }
  return out;
}

const norm = (h) => String(h).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function parseCsv(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  let line = 1;
  let start = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (f += '"'), i++;
      else if (c === '"') q = false;
      else (f += c), c === '\n' && line++;
    } else if (c === '"' && f === '') q = true;
    else if (c === delim) row.push(f), (f = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f);
      rows.push({ cells: row, line: start });
      (row = []), (f = ''), (start = ++line);
    } else f += c;
  }
  if (q) throw new InputError('BAD_CSV', `A quoted value starting on line ${start} is never closed.`);
  if (f !== '' || row.length) row.push(f), rows.push({ cells: row, line: start });
  const [head, ...body] = rows.filter((r) => r.cells.some((x) => x.trim()));
  if (!head || head.cells.length < 2) throw new InputError('BAD_CSV', 'The first line must be a header with at least two column names.');
  const headers = head.cells.map((h) => h.trim());
  const records = body.map((r) => {
    const rec = { __line: r.line };
    headers.forEach((h, k) => (rec[h] = (r.cells[k] ?? '').trim()));
    if (r.cells.slice(headers.length).some((x) => x.trim())) rec.__extraCells = true;
    return rec;
  });
  return { headers, records, format: `csv, "${delim === '\t' ? 'tab' : delim}" separated` };
}

function parseJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new InputError('BAD_JSON', `The file is not valid JSON: ${e.message}`);
  }
  const arrays = data && typeof data === 'object' && !Array.isArray(data) ? Object.values(data).filter(Array.isArray) : [data];
  if (arrays.length !== 1 || !Array.isArray(arrays[0])) throw new InputError('BAD_JSON', 'Expected an array of records, or an object holding one array of records.');
  data = arrays[0];
  const headers = [];
  const records = data.map((item, k) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new InputError('BAD_JSON', `Record ${k + 1} is not an object.`);
    const rec = { __line: k + 1 };
    for (const [key, v] of Object.entries(item)) {
      if (!headers.includes(key)) headers.push(key);
      rec[key] = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v).trim();
    }
    return rec;
  });
  return { headers, records, format: 'json' };
}

/** Reads one CSV or JSON file (at most 20 MB and 200,000 rows). */
function readTable(file) {
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    throw new InputError('FILE_NOT_FOUND', `Cannot open "${file}". Check the path.`);
  }
  if (!st.isFile()) throw new InputError('NOT_A_FILE', `"${file}" is not a file.`);
  if (!st.size) throw new InputError('EMPTY_FILE', `"${file}" is empty.`);
  if (st.size > 20 * 1024 * 1024) throw new InputError('FILE_TOO_LARGE', `"${file}" is over 20 MB. Split it, e.g. by month.`);
  const buf = fs.readFileSync(file);
  if ((buf[0] === 0x50 && buf[1] === 0x4b) || buf.includes(0)) throw new InputError('NOT_TEXT', `"${file}" is not CSV or JSON text (a spreadsheet must be saved as CSV first).`);
  let text = buf.toString('utf8');
  const notes = [];
  if (text.includes('\ufffd')) (text = buf.toString('latin1')), notes.push('The file is not UTF-8 and was read as Latin-1; check accented names.');
  text = text.replace(/^\ufeff/, '');
  const t = /^\s*[[{]/.test(text) ? parseJson(text) : parseCsv(text);
  if (!t.records.length) throw new InputError('NO_ROWS', `"${file}" has no data rows.`);
  if (t.records.length > 200000) throw new InputError('TOO_MANY_ROWS', `"${file}" has over 200,000 rows. Split it, e.g. by month.`);
  return Object.assign(t, { notes });
}

/** Finds the file's column for each field; accepted names are tried in their order of priority. */
function mapColumns(headers, aliases) {
  const map = {};
  const used = new Set();
  for (const [field, names] of Object.entries(aliases)) {
    const hit = names.map((n) => headers.find((h) => !used.has(h) && norm(h) === n)).find(Boolean);
    if (hit) (map[field] = hit), used.add(hit);
  }
  return { map, ignored: headers.filter((h) => !used.has(h)) };
}

/**
 * Reads "1500", "1 500", "1,500.50", "1.500,50", "12,5", "FCFA 2 000", "(30)". mark is "auto",
 * "." or ",". ambiguous: "1,500" (read as 1500) or "1.500" (read as 1.5) could mean either.
 */
function parseNumber(raw, mark = 'auto') {
  let s = String(raw ?? '').trim();
  if (!s || s === '-' || /^n\/?a$/i.test(s)) return { empty: true };
  let neg = /^\(.*\)$/.test(s);
  s = s.replace(/[()\s\u00a0\u202f']/g, '').replace(/[^\d.,-]/g, '');
  if (s.startsWith('-')) (neg = !neg), (s = s.slice(1));
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return { invalid: true };
  let ambiguous = false;
  const dot = s.includes('.');
  const comma = s.includes(',');
  if (mark === ',') s = s.replace(/\./g, '').replace(',', '.');
  else if (mark === '.') s = s.replace(/,/g, '');
  else if (dot && comma) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (comma && /^\d{1,3}(,\d{3})+$/.test(s)) (ambiguous = /^\d{1,3},\d{3}$/.test(s)), (s = s.replace(/,/g, ''));
  else if (comma) s = s.replace(',', '.');
  else if (dot && /^\d{1,3}(\.\d{3}){2,}$/.test(s)) s = s.replace(/\./g, '');
  else if (dot && /^\d{1,3}\.\d{3}$/.test(s)) ambiguous = true;
  if (!/^\d+(\.\d+)?$/.test(s)) return { invalid: true };
  return { value: Number(s) * (neg ? -1 : 1), ambiguous };
}

// Money is added as integer minor units (e.g. cents) so totals are exact.
const toMinor = (v, d) => Math.round(v * 10 ** d);
const fromMinor = (m, d) => Number((m / 10 ** d).toFixed(d));

/** Collects rejected rows; keeps the first 25 as examples. */
function makeRejects() {
  const examples = [];
  let count = 0;
  return {
    add: (line, reason) => (count++, examples.length < 25 && examples.push({ line, reason })),
    result: () => ({ count, examples, more: count - examples.length }),
  };
}

/** Prints the JSON result. Bad input: {"ok": false, "error": ...}, exit code 2. */
function run(main) {
  const print = (o) => process.stdout.write(`${JSON.stringify(o, null, 2)}\n`);
  try {
    const r = main(process.argv.slice(2));
    if (r) print({ ok: true, ...r });
  } catch (e) {
    const known = e instanceof InputError;
    print({ ok: false, error: { code: known ? e.code : 'INTERNAL_ERROR', message: known ? e.message : `Unexpected error: ${e.message}. Nothing was changed.`, ...(e.details ? { details: e.details } : {}) } });
    process.exitCode = known ? 2 : 1;
  }
}
// ==== END SHARED INPUT BLOCK ======================================================================

const ALIASES = {
  sku: ['sku', 'variant_sku', 'reference', 'ref', 'product_code', 'item_code', 'code', 'code_article', 'article', 'handle'],
  name: ['name', 'product_name', 'title', 'product', 'nom', 'nom_du_produit', 'produit', 'designation', 'libelle'],
  price: ['price', 'variant_price', 'regular_price', 'unit_price', 'selling_price', 'sale_price', 'prix', 'prix_de_vente', 'prix_unitaire', 'pu'],
  cost: ['cost', 'cost_per_item', 'cost_price', 'unit_cost', 'purchase_price', 'buying_price', 'cout', 'prix_d_achat', 'prix_achat', 'cout_unitaire'],
  stock: ['stock', 'stock_quantity', 'variant_inventory_qty', 'inventory_quantity', 'quantity_on_hand', 'on_hand', 'available', 'quantity', 'qty', 'inventory', 'quantite', 'qte', 'stock_disponible'],
  threshold: ['low_stock_threshold', 'reorder_level', 'reorder_point', 'min_stock', 'minimum_stock', 'alert_level', 'seuil', 'seuil_d_alerte', 'stock_minimum'],
  category: ['category', 'categories', 'product_category', 'product_type', 'type', 'category_name', 'categorie', 'famille', 'rayon'],
  status: ['status', 'state', 'active', 'is_active', 'statut', 'etat', 'actif'],
  currency: ['currency', 'devise', 'monnaie'],
};
const INACTIVE = new Set(['inactive', 'archived', 'draft', 'disabled', 'false', '0', 'no', 'inactif', 'archive', 'brouillon', 'non', 'desactive']);

function main(argv) {
  const o = parseArgs(argv, { 'low-stock': 'number', 'min-margin': 'number', decimals: 'number', currency: 'string', 'decimal-mark': 'string', top: 'number', help: 'boolean' });
  if (o.help) return process.stdout.write('node analyze-catalogue.js <products.csv|json> [--low-stock N] [--min-margin P] [--decimals D] [--currency CODE] [--decimal-mark ,|.] [--top N]\n'), null;
  if (o._.length !== 1) throw new InputError('NO_INPUT', 'Give exactly one product file.');
  const dec = o.decimals ?? 2;
  if (!Number.isInteger(dec) || dec > 3) throw new InputError('BAD_OPTION', '--decimals must be 0, 1, 2 or 3.');
  const mark = o['decimal-mark'] ?? 'auto';
  if (!['auto', ',', '.'].includes(mark)) throw new InputError('BAD_OPTION', '--decimal-mark must be "," or ".".');
  const lowDefault = o['low-stock'] ?? 5;
  const minMargin = o['min-margin'] ?? 10;
  const top = Math.max(1, Math.min(200, Math.floor(o.top ?? 20)));

  const table = readTable(o._[0]);
  const { map, ignored } = mapColumns(table.headers, ALIASES);
  if (!map.name && !map.sku) throw new InputError('NO_PRODUCT_COLUMNS', 'No product name or SKU column was found.', { columns: table.headers, accepted: { sku: ALIASES.sku, name: ALIASES.name } });

  const findings = [];
  const rejects = makeRejects();
  const add = (code, severity, p, detail) => findings.push({ code, severity, line: p.line, sku: p.sku || null, name: p.name || null, ...(detail ? { detail } : {}) });
  let ambiguous = 0;
  const num = (rec, f) => {
    const r = map[f] ? parseNumber(rec[map[f]], mark) : { empty: true };
    if (r.ambiguous) ambiguous++;
    return r;
  };
  const money = (m) => fromMinor(m, dec);

  const products = [];
  for (const rec of table.records) {
    const p = { line: rec.__line, sku: map.sku ? rec[map.sku] : '', name: map.name ? rec[map.name] : '' };
    if (!p.sku && !p.name) {
      rejects.add(rec.__line, 'no SKU and no name');
      continue;
    }
    if (rec.__extraCells) add('EXTRA_CELLS', 'warning', p, 'more cells than the header: a value may hold an unquoted separator');
    p.category = map.category ? rec[map.category] : '';
    p.currency = (map.currency && rec[map.currency].toUpperCase()) || o.currency || '';
    p.active = !INACTIVE.has(map.status ? norm(rec[map.status]) : '');
    const [price, cost, stock, thr] = ['price', 'cost', 'stock', 'threshold'].map((f) => num(rec, f));
    p.price = price.value !== undefined ? toMinor(price.value, dec) : null;
    p.cost = cost.value !== undefined ? toMinor(cost.value, dec) : null;
    p.stock = stock.value !== undefined ? stock.value : null;
    p.threshold = thr.value !== undefined ? thr.value : lowDefault;

    if (!p.name) add('MISSING_NAME', 'error', p);
    if (!p.sku && map.sku) add('MISSING_SKU', 'warning', p);
    if (map.price) {
      if (price.invalid) add('INVALID_PRICE', 'error', p, `"${rec[map.price]}" is not a number`);
      else if (price.empty) add('MISSING_PRICE', 'error', p);
      else if (p.price < 0) add('NEGATIVE_PRICE', 'error', p);
      else if (p.price === 0 && p.active) add('ZERO_PRICE', 'warning', p, 'an active product is priced at 0');
    }
    if (cost.invalid) add('INVALID_COST', 'warning', p, `"${rec[map.cost]}" is not a number`);
    if (p.cost < 0 && p.cost !== null) add('NEGATIVE_COST', 'error', p);
    if (map.stock) {
      if (stock.invalid) add('INVALID_STOCK', 'error', p, `"${rec[map.stock]}" is not a number`);
      else if (stock.empty) add('MISSING_STOCK', 'warning', p);
      else if (p.stock < 0) add('NEGATIVE_STOCK', 'error', p, `stock is ${p.stock}`);
      else if (!Number.isInteger(p.stock)) add('FRACTIONAL_STOCK', 'warning', p, `stock is ${p.stock}`);
    }
    if (thr.invalid) add('INVALID_ALERT_LEVEL', 'warning', p, `"${rec[map.threshold]}" is not a number`);
    if (p.price !== null && p.cost !== null && p.price >= 0 && p.cost >= 0) {
      if (p.price < p.cost) add('PRICE_BELOW_COST', 'error', p, `price ${money(p.price)} < cost ${money(p.cost)}`);
      else if (p.price > 0) {
        p.margin = Math.round(((p.price - p.cost) / p.price) * 1000) / 10;
        if (p.margin < minMargin) add('LOW_MARGIN', 'warning', p, `margin ${p.margin}%, below ${minMargin}%`);
      }
    }
    if (map.category && !p.category) add('MISSING_CATEGORY', 'info', p);
    if (!p.active && p.stock > 0) add('INACTIVE_WITH_STOCK', 'info', p, `${p.stock} units held for a product marked "${rec[map.status]}"`);
    products.push(p);
  }

  // Duplicates, ignoring case and extra spaces.
  for (const [field, code, severity] of [['sku', 'DUPLICATE_SKU', 'error'], ['name', 'DUPLICATE_NAME', 'info']]) {
    const groups = new Map();
    for (const p of products) {
      const k = p[field].toLowerCase().replace(/\s+/g, ' ');
      if (k) groups.set(k, [...(groups.get(k) || []), p]);
    }
    for (const g of groups.values()) if (g.length > 1) for (const p of g) add(code, severity, p, `on lines ${g.map((x) => x.line).join(', ')}`);
  }

  const assumptions = [`Amounts are rounded to ${dec} decimal place(s) (--decimals).`];
  if (!map.threshold && map.stock) assumptions.push(`No alert-level column: "low" means ${lowDefault} units or fewer (--low-stock).`);
  if (!map.currency) assumptions.push(o.currency ? `All amounts are in ${o.currency}.` : 'No currency column: amounts have no currency. Ask the user which currency they are in.');
  if (map.status) assumptions.push('Inactive, archived and draft products are left out of stock alerts and stock value.');
  const warnings = [...table.notes];
  if (ambiguous) warnings.push(`${ambiguous} value(s) like "1,500" or "1.500" can be read two ways: "," was read as thousands and "." as decimals. If wrong, run again with --decimal-mark ","`);
  const absent = ['price', 'cost', 'stock'].filter((f) => !map[f]);
  if (absent.length) warnings.push(`Not in the file, so not analysed: ${absent.join(', ')}.`);

  const active = products.filter((p) => p.active);
  const currencies = [...new Set(products.map((p) => p.currency))];
  if (currencies.length > 1) warnings.push(`Several currencies (${currencies.map((c) => c || 'none').join(', ')}): totals are per currency, never added together.`);
  const stockValue = currencies.map((cur) => {
    const ps = active.filter((p) => p.currency === cur && p.stock > 0);
    const sum = (f) => money(ps.reduce((s, p) => s + (p[f] > 0 ? Math.round(p[f] * p.stock) : 0), 0));
    return {
      currency: cur || null,
      units: ps.reduce((s, p) => s + p.stock, 0),
      valueAtPrice: map.price ? sum('price') : null,
      valueAtCost: map.cost ? sum('cost') : null,
      unitsWithoutPrice: map.price ? ps.filter((p) => !(p.price > 0)).reduce((s, p) => s + p.stock, 0) : null,
      unitsWithoutCost: map.cost ? ps.filter((p) => !(p.cost > 0)).reduce((s, p) => s + p.stock, 0) : null,
    };
  });
  const brief = (p) => ({ line: p.line, sku: p.sku || null, name: p.name || null, stock: p.stock, alertLevel: p.threshold, ...(p.price !== null ? { price: money(p.price) } : {}), ...(p.currency ? { currency: p.currency } : {}) });
  const tracked = active.filter((p) => p.stock !== null && p.stock >= 0);
  const out = tracked.filter((p) => p.stock === 0);
  const low = tracked.filter((p) => p.stock > 0 && p.stock <= p.threshold).sort((a, b) => a.stock / (a.threshold || 1) - b.stock / (b.threshold || 1));
  const withMargin = products.filter((p) => typeof p.margin === 'number');
  const perCategory = {};
  for (const p of products) perCategory[p.category || '(none)'] = (perCategory[p.category || '(none)'] || 0) + 1;
  const counts = {};
  for (const f of findings) counts[f.code] = (counts[f.code] || 0) + 1;
  const rank = { error: 0, warning: 1, info: 2 };
  findings.sort((a, b) => rank[a.severity] - rank[b.severity] || a.line - b.line);
  const bySeverity = (s) => findings.filter((f) => f.severity === s).length;

  return {
    kind: 'catalogue-analysis',
    source: { file: o._[0], format: table.format, rows: table.records.length, columns: map, ignoredColumns: ignored },
    summary: {
      products: products.length,
      active: active.length,
      inactive: products.length - active.length,
      categories: Object.keys(perCategory).length,
      outOfStock: map.stock ? out.length : null,
      lowStock: map.stock ? low.length : null,
      problems: { errors: bySeverity('error'), warnings: bySeverity('warning'), info: bySeverity('info') },
    },
    stockValue: map.stock ? stockValue : null,
    outOfStock: { total: out.length, items: out.slice(0, top).map(brief) },
    lowStock: { total: low.length, items: low.slice(0, top).map(brief) },
    margins: withMargin.length
      ? {
          productsWithCost: withMargin.length,
          averagePercent: Math.round((withMargin.reduce((s, p) => s + p.margin, 0) / withMargin.length) * 10) / 10,
          lowest: [...withMargin].sort((a, b) => a.margin - b.margin).slice(0, 10).map((p) => ({ ...brief(p), marginPercent: p.margin })),
        }
      : null,
    productsPerCategory: perCategory,
    problemCounts: counts,
    problems: findings.slice(0, top * 5),
    problemsNotListed: Math.max(0, findings.length - top * 5),
    rejectedRows: rejects.result(),
    assumptions,
    warnings,
    note: 'Analysis of the file only. Nothing was changed in any store or system.',
  };
}

run(main);
