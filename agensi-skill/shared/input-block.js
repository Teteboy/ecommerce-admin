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
  if (st.size > 20 * 1024 * 1024) throw new InputError('FILE_TOO_LARGE', `"${file}" is over 20 MB. Split it, for example by month.`);
  const buf = fs.readFileSync(file);
  if (buf[0] === 0x50 && buf[1] === 0x4b) throw new InputError('NOT_TEXT', `"${file}" is a spreadsheet (.xlsx) or ZIP. Export it as CSV first.`);
  if (buf.includes(0)) throw new InputError('NOT_TEXT', `"${file}" is not a text file. Export it as CSV or JSON.`);
  let text = buf.toString('utf8');
  const notes = [];
  if (text.includes('\ufffd')) (text = buf.toString('latin1')), notes.push('The file is not UTF-8 and was read as Latin-1; check accented names.');
  text = text.replace(/^\ufeff/, '');
  const t = /^\s*[[{]/.test(text) ? parseJson(text) : parseCsv(text);
  if (!t.records.length) throw new InputError('NO_ROWS', `"${file}" has no data rows.`);
  if (t.records.length > 200000) throw new InputError('TOO_MANY_ROWS', `"${file}" has over 200,000 rows. Split it, for example by month.`);
  return Object.assign(t, { notes });
}

/** Finds the file's column for each field from accepted names (English and French). */
function mapColumns(headers, aliases) {
  const map = {};
  const used = new Set();
  for (const [field, names] of Object.entries(aliases)) {
    const hit = headers.find((h) => !used.has(h) && names.includes(norm(h)));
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
