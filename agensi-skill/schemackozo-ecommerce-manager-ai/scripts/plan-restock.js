#!/usr/bin/env node
/*
 * SCHEMACKOZO E-Commerce Manager AI: restock plan from a product export (stock) and an order
 * export (sales), both CSV or JSON. For each product: units sold per day over a recent window,
 * days of stock left, whether it runs out before a delivery could arrive, and a suggested order
 * quantity. Suggestions only: changes nothing, places no order, writes no file, reads no
 * environment variable, uses no network.
 *
 *   node plan-restock.js --products products.csv --sales orders.csv
 *        [--days 30] [--lead-days 7] [--cover-days 30] [--low-stock 5] [--as-of YYYY-MM-DD]
 *        [--include-cancelled] [--dedupe-lines] [--date-format DMY|MDY] [--decimals 2] [--currency XAF]
 *        [--decimal-mark ,|.] [--top 50]
 * --days: sales window ending on --as-of (default: latest order date). --lead-days: delivery
 * time. --cover-days: days of sales the order should cover after it arrives.
 * Exit 0: plan printed. Exit 2: unusable input or option (JSON error printed).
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

// ==== BEGIN SHARED DATE BLOCK =====================================================================
// Same code in each script that reads dates.
/** For dates written a/b/yyyy: DMY if a day > 12 appears first, MDY if second, else AMBIGUOUS. */
function detectDateOrder(values, requested) {
  if (requested) {
    const v = String(requested).toUpperCase();
    if (!['DMY', 'MDY', 'YMD'].includes(v)) throw new InputError('BAD_OPTION', '--date-format must be DMY, MDY or YMD.');
    return v;
  }
  let [dmy, mdy, seen] = [false, false, false];
  for (const raw of values) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}/.exec(String(raw).trim());
    if (m) (seen = true), (dmy ||= +m[1] > 12), (mdy ||= +m[2] > 12);
  }
  if (dmy && mdy) throw new InputError('MIXED_DATE_FORMATS', 'Dates mix day-first and month-first order (--date-format).');
  return dmy ? 'DMY' : mdy ? 'MDY' : seen ? 'AMBIGUOUS' : 'YMD';
}

/** Returns "YYYY-MM-DD" (time ignored) or null when the value is not a real date. */
function parseDate(raw, order) {
  const s = String(raw ?? '').trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T\s])/.exec(s);
  let y, mo, d;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:$|[T\s])/.exec(s))) {
    if (order === 'MDY') [, mo, d, y] = m;
    else if (order === 'DMY' || m[1] === m[2]) [, d, mo, y] = m;
    else return null;
  } else return null;
  const dt = new Date(Date.UTC(+y, +mo - 1, +d));
  return dt.getUTCFullYear() === +y && dt.getUTCMonth() === +mo - 1 && dt.getUTCDate() === +d ? dt.toISOString().slice(0, 10) : null;
}

const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
function isoOption(v, name) {
  if (v === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || !parseDate(v)) throw new InputError('BAD_OPTION', `--${name} must be a date written YYYY-MM-DD.`);
  return String(v);
}
// ==== END SHARED DATE BLOCK =======================================================================

// ==== BEGIN SHARED ORDERS BLOCK ===================================================================
// Same code in each script that reads an order export (one row per order or per order line).
const ORDER_COLUMNS = {
  order: ['order_number', 'order_id', 'order', 'order_no', 'numero_de_commande', 'numero_commande', 'n_de_commande', 'n_commande', 'no_commande', 'commande', 'invoice', 'invoice_number', 'facture', 'numero_facture'],
  date: ['order_date', 'date', 'created_at', 'created', 'date_paid', 'paid_at', 'date_de_commande', 'date_commande', 'date_facture'],
  status: ['order_status', 'status', 'fulfillment_status', 'statut', 'statut_commande', 'etat'],
  payment: ['payment_status', 'financial_status', 'statut_paiement', 'etat_paiement', 'paiement'],
  customer: ['customer_email', 'email', 'billing_email', 'customer', 'customer_name', 'client', 'email_client', 'nom_client'],
  sku: ['sku', 'lineitem_sku', 'item_sku', 'variant_sku', 'product_code', 'reference', 'ref', 'code_article', 'code'],
  product: ['product_name', 'lineitem_name', 'item_name', 'product', 'item', 'name', 'produit', 'nom_du_produit', 'article', 'designation', 'libelle'],
  qty: ['quantity', 'lineitem_quantity', 'item_quantity', 'qty', 'quantite', 'qte', 'units'],
  unit: ['unit_price', 'lineitem_price', 'item_price', 'item_cost', 'price', 'prix_unitaire', 'prix', 'pu'],
  line: ['line_total', 'line_amount', 'item_total', 'subtotal_line', 'montant_ligne', 'total_ligne'],
  total: ['order_total', 'order_total_amount', 'total', 'total_amount', 'grand_total', 'amount', 'montant_total', 'total_ttc', 'montant'],
  currency: ['currency', 'order_currency', 'devise', 'monnaie'],
};
const ORDER_STATUS = {
  pending: ['pending', 'new', 'on_hold', 'awaiting_payment', 'en_attente', 'attente', 'nouveau', 'nouvelle'],
  processing: ['processing', 'confirmed', 'preparing', 'unfulfilled', 'partially_fulfilled', 'partial', 'en_cours', 'confirme', 'confirmee', 'en_preparation'],
  shipped: ['shipped', 'dispatched', 'out_for_delivery', 'expedie', 'expediee', 'en_livraison'],
  delivered: ['delivered', 'completed', 'complete', 'fulfilled', 'livre', 'livree', 'termine', 'terminee'],
  cancelled: ['cancelled', 'canceled', 'failed', 'void', 'annule', 'annulee', 'echoue', 'echouee'],
  refunded: ['refunded', 'returned', 'rembourse', 'remboursee', 'retourne', 'retournee'],
};
const statusOf = (raw) => Object.keys(ORDER_STATUS).find((k) => ORDER_STATUS[k].includes(norm(raw))) || norm(raw) || 'unknown';
const NOT_SOLD = ['cancelled', 'refunded'];

/**
 * Reads an order file into orders { id, date, status, cur, customer, payment, total, value, lines }.
 * opt: { dec, mark, dateFormat, currency, dedupe }. Duplicates and conflicts are counted, never hidden.
 */
function readOrders(file, opt) {
  const table = readTable(file);
  const { map, ignored } = mapColumns(table.headers, ORDER_COLUMNS);
  // Shopify order exports hold the order number ("#1001") in "Name" next to "Lineitem name".
  const shop = !map.order && norm(map.product || '') === 'lineitem_name' && ignored.find((h) => norm(h) === 'name');
  if (shop) (map.order = shop), ignored.splice(ignored.indexOf(shop), 1);
  const lineLevel = Boolean((map.sku || map.product) && map.qty && (map.unit || map.line));
  if (!map.date) throw new InputError('NO_DATE_COLUMN', 'No order date column found.', { columns: table.headers, accepted: ORDER_COLUMNS.date });
  if (!lineLevel && !map.total) throw new InputError('NO_AMOUNT_COLUMNS', 'Need an order total, or product, quantity and price.', { columns: table.headers });
  const dateOrder = detectDateOrder(table.records.map((r) => r[map.date]), opt.dateFormat);
  if (dateOrder === 'AMBIGUOUS') throw new InputError('AMBIGUOUS_DATES', 'Dates like 03/04/2026 can be day- or month-first: ask the user, then use --date-format.');
  const rejects = makeRejects();
  const c = { duplicateLines: 0, duplicateOrders: 0, conflicts: 0, totalMismatch: 0, ambiguous: 0 };
  const orders = new Map();
  const seen = new Set();
  const num = (rec, f) => {
    const r = map[f] ? parseNumber(rec[map[f]], opt.mark) : { empty: true };
    if (r.ambiguous) c.ambiguous++;
    return r;
  };
  for (const rec of table.records) {
    const date = parseDate(rec[map.date], dateOrder);
    if (!date) {
      rejects.add(rec.__line, `date "${rec[map.date]}" is invalid`);
      continue;
    }
    const total = num(rec, 'total');
    if (total.invalid) {
      rejects.add(rec.__line, `total "${rec[map.total]}" is invalid`);
      continue;
    }
    const id = (map.order && rec[map.order]) || `line ${rec.__line}`;
    const cur = (map.currency && rec[map.currency].toUpperCase()) || opt.currency || '';
    let status = map.status ? statusOf(rec[map.status]) : 'unknown';
    const payment = map.payment ? norm(rec[map.payment]) || 'unknown' : null;
    // A refunded or voided payment means no sale, even when the order status says otherwise.
    if (['refunded', 'voided', 'rembourse', 'remboursee'].includes(payment) && !NOT_SOLD.includes(status)) status = 'refunded';
    const tot = total.value !== undefined ? toMinor(total.value, opt.dec) : null;
    let ord = orders.get(id);
    if (ord && !lineLevel) {
      c.duplicateOrders++;
      if (ord.total !== tot) c.conflicts++;
      continue;
    }
    if (!ord) {
      ord = { id, date, status, cur, customer: map.customer ? rec[map.customer].toLowerCase() : '', payment, total: tot, lines: [] };
      orders.set(id, ord);
      // Later lines may leave status, currency and total blank (Shopify): blank means "as above".
    } else if (ord.date !== date || (rec[map.status] && ord.status !== status) || (cur && ord.cur !== cur) || (tot !== null && ord.total !== null && ord.total !== tot)) c.conflicts++;
    if (!lineLevel) continue;
    const [qty, unit, line] = ['qty', 'unit', 'line'].map((f) => num(rec, f));
    if (qty.invalid || unit.invalid || line.invalid || qty.value === undefined || (line.value ?? unit.value) === undefined) {
      rejects.add(rec.__line, 'quantity or price missing or invalid');
      continue;
    }
    const key = [id, rec[map.sku] || '', rec[map.product] || '', qty.value, unit.value, line.value].join('|');
    if (seen.has(key)) {
      c.duplicateLines++;
      if (opt.dedupe) continue;
    }
    seen.add(key);
    const amount = line.value !== undefined ? toMinor(line.value, opt.dec) : Math.round(qty.value * toMinor(unit.value, opt.dec));
    ord.lines.push({ sku: map.sku ? rec[map.sku] : '', name: map.product ? rec[map.product] : '', qty: qty.value, amount });
  }
  const all = [...orders.values()];
  for (const ord of all) {
    const sum = ord.lines.reduce((s, l) => s + l.amount, 0);
    if (ord.total !== null && ord.lines.length && sum !== ord.total) c.totalMismatch++;
    ord.value = ord.total !== null ? ord.total : sum;
  }
  if (!all.length) throw new InputError('NO_VALID_ROWS', 'No row could be read.', { rejectedRows: rejects.result() });
  // Data issues are counts; references/data-formats.md explains each one to the user.
  const issues = Object.fromEntries(Object.entries({ ...c, noOrderNumberColumn: !map.order, severalCurrencies: new Set(all.map((x) => x.cur)).size > 1, duplicateLinesDropped: opt.dedupe && c.duplicateLines }).filter(([, v]) => v));
  const warnings = [...table.notes];
  const source = { file, format: table.format, rows: table.records.length, shape: lineLevel ? 'order lines' : 'orders', ordersRead: all.length, dateFormat: dateOrder, columns: map, ignoredColumns: ignored, issues };
  return { all, map, lineLevel, counts: c, rejects, warnings, source };
}

/** Options every order-reading script accepts. */
const ORDER_OPTIONS = { 'date-format': 'string', decimals: 'number', currency: 'string', 'decimal-mark': 'string', 'dedupe-lines': 'boolean', 'include-cancelled': 'boolean', 'as-of': 'string', help: 'boolean' };
function orderOptions(o) {
  const dec = o.decimals ?? 2;
  if (!Number.isInteger(dec) || dec > 3) throw new InputError('BAD_OPTION', '--decimals must be 0, 1, 2 or 3.');
  const mark = o['decimal-mark'] ?? 'auto';
  if (!['auto', ',', '.'].includes(mark)) throw new InputError('BAD_OPTION', '--decimal-mark must be "," or ".".');
  return { dec, mark, dateFormat: o['date-format'], currency: o.currency, dedupe: o['dedupe-lines'] };
}
// ==== END SHARED ORDERS BLOCK =====================================================================

const PRODUCT_COLUMNS = {
  sku: ['sku', 'variant_sku', 'reference', 'ref', 'product_code', 'item_code', 'code', 'code_article', 'article', 'handle'],
  name: ['name', 'product_name', 'title', 'product', 'nom', 'nom_du_produit', 'produit', 'designation', 'libelle'],
  stock: ['stock', 'stock_quantity', 'variant_inventory_qty', 'inventory_quantity', 'quantity_on_hand', 'on_hand', 'available', 'quantity', 'qty', 'inventory', 'quantite', 'qte', 'stock_disponible'],
  threshold: ['low_stock_threshold', 'reorder_level', 'reorder_point', 'min_stock', 'minimum_stock', 'alert_level', 'seuil', 'seuil_d_alerte', 'stock_minimum'],
  lead: ['lead_time', 'lead_time_days', 'lead_days', 'delai', 'delai_livraison', 'delai_d_approvisionnement'],
  cost: ['cost', 'cost_per_item', 'cost_price', 'unit_cost', 'purchase_price', 'buying_price', 'cout', 'prix_d_achat', 'prix_achat', 'cout_unitaire'],
  status: ['status', 'state', 'active', 'is_active', 'statut', 'etat', 'actif'],
};
const INACTIVE = new Set(['inactive', 'archived', 'draft', 'disabled', 'false', '0', 'no', 'inactif', 'archive', 'brouillon', 'non', 'desactive']);
const URGENCY = ['OUT_OF_STOCK', 'RUNS_OUT_BEFORE_DELIVERY', 'BELOW_ALERT_LEVEL', 'REORDER_SOON', 'OK', 'NO_RECENT_SALES'];

function main(argv) {
  const o = parseArgs(argv, { ...ORDER_OPTIONS, products: 'string', sales: 'string', days: 'number', 'lead-days': 'number', 'cover-days': 'number', 'low-stock': 'number', top: 'number' });
  if (o.help) return process.stdout.write('See the top of plan-restock.js.\n'), null;
  if (!o.products || !o.sales) throw new InputError('NO_INPUT', 'Give --products FILE and --sales FILE.');
  const opt = orderOptions(o);
  const days = o.days ?? 30;
  if (!Number.isInteger(days) || days < 1) throw new InputError('BAD_OPTION', '--days must be a whole number.');
  const lead = o['lead-days'] ?? 7;
  const cover = o['cover-days'] ?? 30;
  const lowDefault = o['low-stock'] ?? 5;
  const top = Math.max(1, Math.min(500, Math.floor(o.top ?? 50)));

  const table = readTable(o.products);
  const { map } = mapColumns(table.headers, PRODUCT_COLUMNS);
  if (!map.stock || (!map.sku && !map.name)) throw new InputError('NO_PRODUCT_COLUMNS', 'Products need stock and SKU or name columns.', { columns: table.headers });
  const rejects = makeRejects();
  const products = [];
  const val = (rec, f) => (map[f] ? parseNumber(rec[map[f]], opt.mark).value : undefined);
  for (const rec of table.records) {
    const p = { sku: map.sku ? rec[map.sku] : '', name: map.name ? rec[map.name] : '', stock: val(rec, 'stock'), threshold: val(rec, 'threshold') ?? lowDefault, lead: val(rec, 'lead') ?? lead, cost: val(rec, 'cost'), sold: 0 };
    if (!p.sku && !p.name) rejects.add(rec.__line, 'no SKU or name');
    else if (p.stock === undefined) rejects.add(rec.__line, `stock "${rec[map.stock]}" is not a number`);
    else if (!INACTIVE.has(map.status ? norm(rec[map.status]) : '')) products.push({ ...p, cost: p.cost !== undefined ? toMinor(p.cost, opt.dec) : null });
  }
  if (!products.length) throw new InputError('NO_VALID_ROWS', 'No active product with usable stock.', { rejectedRows: rejects.result() });

  const { all, warnings, source } = readOrders(o.sales, opt);
  const asOf = isoOption(o['as-of'], 'as-of') || all.map((x) => x.date).sort().pop();
  const start = addDays(asOf, 1 - days);
  const key = (s) => s.toLowerCase().replace(/\s+/g, ' ');
  const index = (f) => {
    const m = new Map();
    for (const p of products) if (p[f]) m.has(key(p[f])) ? (m.get(key(p[f])).dup = true) : m.set(key(p[f]), p);
    return m;
  };
  const bySku = index('sku');
  const byName = index('name');
  const dups = [...bySku.values()].filter((p) => p.dup);
  if (dups.length) warnings.push(`SKU on several rows: ${dups.map((p) => p.sku).join(', ')}; sales went to the first.`);
  if (products.some((p) => p.stock < 0)) warnings.push('Negative stock (a data error) is treated as 0.');
  const unknown = new Map();
  let matchedByName = 0;
  let lines = 0;
  for (const x of all) {
    if (x.date < start || x.date > asOf || (!o['include-cancelled'] && NOT_SOLD.includes(x.status))) continue;
    for (const l of x.lines) {
      lines++;
      let p = l.sku && bySku.get(key(l.sku));
      if (!p && l.name) (p = byName.get(key(l.name))) && matchedByName++;
      if (p) p.sold += l.qty;
      else unknown.set(l.sku || l.name, (unknown.get(l.sku || l.name) || 0) + l.qty);
    }
  }
  if (!lines) warnings.push(`No product sold ${start} to ${asOf}: only alert levels used.`);

  const plan = products.map((p) => {
    const perDay = p.sold / days;
    const daysLeft = perDay > 0 ? Math.floor(Math.max(0, p.stock) / perDay) : null;
    const target = Math.max(Math.ceil(perDay * (p.lead + cover)), Math.floor(p.threshold) + 1);
    const suggested = Math.max(0, target - Math.max(0, p.stock));
    const left = daysLeft ?? Infinity;
    const status = p.stock <= 0 ? 'OUT_OF_STOCK' : left < p.lead ? 'RUNS_OUT_BEFORE_DELIVERY' : p.stock <= p.threshold ? 'BELOW_ALERT_LEVEL' : left < p.lead + cover ? 'REORDER_SOON' : perDay > 0 ? 'OK' : 'NO_RECENT_SALES';
    const order = status === 'OK' || status === 'NO_RECENT_SALES' ? 0 : suggested;
    const est = p.cost !== null && order ? { estimatedCost: fromMinor(order * p.cost, opt.dec) } : {};
    return { sku: p.sku || null, name: p.name || null, status, stock: p.stock, alertLevel: p.threshold, soldInWindow: p.sold, unitsPerDay: Math.round(perDay * 100) / 100, daysOfStockLeft: daysLeft, leadDays: p.lead, suggestedOrderQuantity: order, ...est };
  });
  plan.sort((a, b) => URGENCY.indexOf(a.status) - URGENCY.indexOf(b.status) || (a.daysOfStockLeft ?? 1e9) - (b.daysOfStockLeft ?? 1e9));
  const toOrder = plan.filter((r) => r.suggestedOrderQuantity > 0);
  const counts = Object.fromEntries(URGENCY.map((s) => [s, plan.filter((r) => r.status === s).length]));
  const withCost = toOrder.filter((r) => 'estimatedCost' in r);

  const assumptions = [
    `Units per day = units sold ${start} to ${asOf} / ${days}.`,
    `Suggested = units per day x (delivery + ${cover} days), at least alert level + 1, minus stock.`,
    `Delivery ${lead} days (--lead-days), alert level ${lowDefault} (--low-stock), unless the file gives them.`,
    'Inactive products and cancelled or refunded orders are left out.',
  ];
  if (matchedByName) warnings.push(`${matchedByName} sale line(s) matched a product by name, not SKU.`);
  if (unknown.size) warnings.push(`${unknown.size} product(s) sold but not in the product file (salesNotInCatalogue).`);

  return {
    kind: 'restock-plan',
    source: { products: { file: o.products, format: table.format, rows: table.records.length, columns: map }, sales: source },
    window: { from: start, to: asOf, days },
    summary: { products: plan.length, ...counts, toOrder: toOrder.length, estimatedCost: withCost.length ? fromMinor(withCost.reduce((s, r) => s + toMinor(r.estimatedCost, opt.dec), 0), opt.dec) : null, productsInEstimatedCost: withCost.length },
    plan: plan.slice(0, top),
    productsNotListed: Math.max(0, plan.length - top),
    salesNotInCatalogue: [...unknown.entries()].slice(0, 25).map(([product, units]) => ({ product, units })),
    rejectedRows: rejects.result(),
    assumptions,
    warnings,
    note: 'Suggestions only. No purchase order was placed and no stock was changed.',
  };
}

run(main);
