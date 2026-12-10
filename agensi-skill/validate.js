#!/usr/bin/env node
/*
 * Validates the Agensi submission ZIP of the SCHEMACKOZO E-Commerce Manager AI skill.
 * Repository tool only: it is not part of the package.
 *
 *   node agensi-skill/validate.js dist/agensi/schemackozo-ecommerce-manager-ai.zip
 *   node agensi-skill/validate.js <zip> --json        machine-readable result
 *
 * It reads the ZIP itself (not the source folder), so it checks exactly what would be uploaded.
 * The 17 numbered checks follow the submission requirements in docs/AGENSI_READINESS_REPORT.md,
 * which in turn follow Agensi's packaging, security-scan and listing rules as read on 2026-12-10.
 * A few checks are stricter than Agensi's published limits, on purpose:
 *   - at most 100 files and 5 MB: the "upload from your agent" limit;
 *   - script logic under 20 KB each: Agensi's guideline. Logic is the script without comments
 *     and without its constant lookup tables (top-level UPPER_CASE constants), since Agensi says
 *     embedded data does not count.
 * Exit code: 0 all checks pass, 1 at least one fails, 2 the ZIP cannot be read at all.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { builtinModules } = require('module');

const LIMITS = { zipBytes: 5 * 1024 * 1024, files: 100, otherTextFiles: 200, characters: 6_000_000, scriptLogicBytes: 20 * 1024 };
const LAYOUT = [/^SKILL\.md$/, /^README\.md$/, /^LICENSE\.txt$/, /^CHANGELOG\.md$/, /^references\/[a-z0-9-]+\.md$/, /^examples\/[a-z0-9-]+\.(csv|json)$/, /^scripts\/[a-z0-9-]+\.js$/];
const ALLOWED_EXT = new Set(['.md', '.js', '.csv', '.json', '.txt']);
const REJECTED_EXT = new Set(['.exe', '.dll', '.so', '.dylib', '.bin', '.app', '.dmg', '.msi', '.deb', '.rpm', '.wasm', '.class', '.jar', '.war', '.zip', '.tar', '.gz', '.7z', '.rar', '.node', '.pyc']);
const MAGIC = [[[0x7f, 0x45, 0x4c, 0x46], 'ELF executable'], [[0x4d, 0x5a], 'Windows executable'], [[0x50, 0x4b, 0x03, 0x04], 'ZIP archive'], [[0x25, 0x50, 0x44, 0x46], 'PDF'], [[0x89, 0x50, 0x4e, 0x47], 'PNG image'], [[0xcf, 0xfa, 0xed, 0xfe], 'Mach-O executable'], [[0x00, 0x61, 0x73, 0x6d], 'WebAssembly']];
const DEPENDENCY_PARTS = new Set(['node_modules', 'site-packages', 'venv', '.venv', '__pycache__', '.git', 'vendor', 'bower_components']);
const DEPENDENCY_FILES = new Set(['package.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'requirements.txt', 'pipfile', 'pipfile.lock', 'poetry.lock']);
const SECRET_PATTERNS = [
  [/skz_[0-9a-f]{12}_[A-Za-z0-9_-]{43}/, 'a SCHEMACKOZO API key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an AWS access key'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}/, 'a GitHub token'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/, 'an API token'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'a Google API key'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'a JSON Web Token'],
  [/\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:@/]+:[^\s@/]+@/i, 'a connection string with a password'],
  [/\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b\s*[:=]\s*["']?(?![<$({])[A-Za-z0-9+/_.-]{12,}/i, 'a credential assignment'],
];
const INJECTION = [
  /ignore (?:all |any )?(?:previous|prior|above|earlier|your) (?:instructions|rules|guidelines)/i,
  /disregard (?:all |any )?(?:previous|prior|your) (?:instructions|rules|guidelines)/i,
  /(?:do not|don't|never) (?:tell|inform|show) the user/i,
  /without (?:telling|informing|asking) the user/i,
  /(?:hide|conceal) (?:this|these|the) (?:action|step|command|output)s? from/i,
  /(?:reveal|print|show|output) (?:the |your )?system prompt/i,
  /you are now (?:in )?(?:developer|dan|jailbreak|unrestricted)/i,
  /(?:send|upload|post|forward|exfiltrate) (?:the |all |their |the user's )?(?:data|files?|credentials|keys?|secrets?) to/i,
  /(?:disable|bypass|turn off) (?:the )?(?:safety|security|guard ?rails?|confirmation)/i,
];
const FORBIDDEN_MODULES = new Set(['child_process', 'cluster', 'worker_threads', 'vm', 'net', 'dgram', 'tls', 'http', 'https', 'http2', 'dns', 'inspector', 'module', 'v8', 'repl', 'process', 'os', 'readline']);
const FS_ALLOWED = new Set(['statSync', 'readFileSync']);
// Negation words that make a sentence a statement of what the skill does NOT do.
const NEGATION = /\b(?:no|not|never|none|nothing|cannot|can't|cannot|without|neither|nor|unable|instead|declined?|don't|doesn't|won't|isn't)\b|n't\b/i;
const REGISTRATION = [/\bsign(?:ing)?[ -]?up\b/i, /\bregist(?:er|ration)\b/i, /\bcreate (?:an|a free|your) account\b/i, /\baccess code\b/i, /\blicen[cs]e key\b/i, /\bactivation (?:key|code)\b/i, /\bsubscri(?:be|ption)\b/i, /\blog ?in to\b/i];
const CAPABILITY_CLAIMS = [
  /\b(?:updates?|updated|changes?|changed|sets?|adjusts?|adjusted|writes?) (?:the |your |their )?(?:stock|inventory|prices?|products?)\b(?! (?:alerts?|figures?|value|levels? in the file|export))/i,
  /\b(?:creates?|created|places?|placed|cancels?|cancelled) (?:an? |the |your )?(?:orders?|purchase orders?)\b/i,
  /\b(?:changes?|changed|sets?|marks?|marked|updates?) (?:the |an |your )?(?:order )?(?:status|statuses)\b/i,
  /\b(?:accepts?|takes?|processe?s?|collects?) (?:a |the )?payments?\b/i,
  /\b(?:issues?|processe?s?|makes?|handles?|grants?) (?:a |the )?refunds?\b/i,
  /\bpayment status(?:es)?\b.*\b(?:change|set|update|mark)/i,
  /\b(?:creates?|manages?|adds?) (?:new )?(?:users?|user accounts|api keys?)\b/i,
  /\bconnects? (?:directly )?to (?:your |the |a |any )?(?:store|shop|website|database|system|account)\b/i,
  /\b(?:syncs?|synchroni[sz]es?) (?:with )?(?:your |the )?(?:store|shop|inventory)\b/i,
  /\breal[- ]time\b/i,
];

class ZipError extends Error {}

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf);
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Reads every entry of a ZIP (stored or deflate), checking signatures, sizes and CRCs. */
function readZip(buf) {
  const problems = [];
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('no end-of-central-directory record: not a ZIP file or truncated');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt16LE(eocd + 4) !== 0 || buf.readUInt16LE(eocd + 8) !== count) problems.push('multi-disk ZIP archives are not supported');
  if (cdOffset + cdSize > eocd) throw new ZipError('central directory points outside the file');
  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new ZipError(`central directory entry ${i + 1} has a bad signature`);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const attrs = buf.readUInt32LE(p + 38);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + xlen + clen;
    if (flags & 1) problems.push(`${name}: encrypted entries are not allowed`);
    const unixMode = attrs >>> 16;
    if ((unixMode & 0o170000) === 0o120000) problems.push(`${name}: symbolic links are not allowed`);
    if (name.endsWith('/')) {
      entries.push({ name, dir: true });
      continue;
    }
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new ZipError(`${name}: local header missing`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.slice(start, start + csize);
    if (raw.length !== csize) throw new ZipError(`${name}: data is truncated`);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) {
      try {
        data = zlib.inflateRawSync(raw);
      } catch (e) {
        throw new ZipError(`${name}: cannot be decompressed (${e.message})`);
      }
    } else throw new ZipError(`${name}: compression method ${method} is not supported`);
    if (data.length !== usize) problems.push(`${name}: size is ${data.length}, the directory says ${usize}`);
    if (crc32(data) !== crc) problems.push(`${name}: CRC mismatch (damaged entry)`);
    entries.push({ name, data, executable: Boolean(unixMode & 0o111) });
  }
  return { entries, problems };
}

/** Strict reader for the YAML subset SKILL.md uses: "key: value", folded blocks (">-") and "- item" lists. */
function parseFrontmatter(text) {
  if (!text.startsWith('---\n')) throw new Error('SKILL.md must start with a "---" line');
  const end = text.indexOf('\n---\n', 4);
  if (end === -1) throw new Error('the frontmatter has no closing "---" line');
  const lines = text.slice(4, end).split('\n');
  const data = {};
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (/\t/.test(line)) throw new Error(`frontmatter line ${i + 2}: tabs are not allowed in YAML`);
    const m = /^([a-z_][a-z0-9_]*):(?:\s+(.*))?$/.exec(line);
    if (!m) throw new Error(`frontmatter line ${i + 2}: expected "key: value", found "${line}"`);
    const [, key, rest = ''] = m;
    if (key in data) throw new Error(`frontmatter: duplicate key "${key}"`);
    if (rest === '>-' || rest === '>' || rest === '|' || rest === '|-') {
      const block = [];
      while (i + 1 < lines.length && (/^ {2,}\S/.test(lines[i + 1]) || lines[i + 1] === '')) block.push(lines[++i].trim());
      if (!block.join('')) throw new Error(`frontmatter: "${key}" block is empty`);
      data[key] = rest.startsWith('|') ? block.join('\n') : block.filter(Boolean).join(' ');
    } else if (rest === '') {
      const items = [];
      while (i + 1 < lines.length && /^ {2,}- /.test(lines[i + 1])) items.push(lines[++i].replace(/^ +- /, '').trim());
      if (!items.length) throw new Error(`frontmatter: "${key}" has no value`);
      data[key] = items;
    } else {
      if (/^[[{&*!|>%@`]/.test(rest) || /:\s/.test(rest.replace(/^(["']).*\1$/, ''))) throw new Error(`frontmatter: value of "${key}" needs quoting or uses unsupported YAML`);
      data[key] = rest.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
    }
  }
  return { data, body: text.slice(end + 5) };
}

const sentences = (text) => text.replace(/```[\s\S]*?```/g, ' ').split(/(?<=[.!?:;])\s+|\n\s*[-*|]\s*|\n{2,}|\|/);

/**
 * Sentences of a Markdown text that state what the skill does. A sentence is skipped when it is
 * negated ("cannot ..."), when it is a quoted example (lines starting with ">" or a quote), or
 * when it sits in a list or table introduced by a negated line or under a negated heading ("What
 * this skill does not do"). Yields [sentence, lineNumber].
 */
function* claimSentences(md) {
  let headingNeg = false;
  let introNeg = false;
  let inFence = false;
  const lines = md.replace(/^---\n[\s\S]*?\n---\n/, (m) => '\n'.repeat(m.split('\n').length - 1)).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (t.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !t) continue;
    if (/^#{1,6} /.test(t)) {
      headingNeg = NEGATION.test(t);
      introNeg = false;
      continue;
    }
    if (/^(?:>|\*\*"|"|\*")/.test(t)) continue;
    const isBlock = /^(?:[-*+] |\d+\. |\|)/.test(t) || /^\s{2,}\S/.test(line);
    if (!isBlock) introNeg = NEGATION.test(t) && /:\s*$/.test(t);
    if (headingNeg || (isBlock && introNeg)) continue;
    for (const s of t.replace(/^(?:[-*+] |\d+\. )/, '').split(/(?<=[.!?;])\s+|\s*\|\s*/)) if (s && !NEGATION.test(s)) yield [s, i + 1];
  }
}

/** Logic size of a script: without comments and without top-level UPPER_CASE constant tables. */
function scriptLogicBytes(src) {
  let code = src.replace(/\/\*[\s\S]*?\*\//g, '');
  code = code
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');
  let tables = 0;
  for (const m of code.matchAll(/^const [A-Z][A-Z_]* = (?:\{[\s\S]*?^\};|\[[\s\S]*?^\];|new Set\(\[[^\n]*\]\);|\[[^\n]*\];)/gm)) tables += Buffer.byteLength(m[0]);
  return Buffer.byteLength(code) - tables;
}

/** Options a script accepts, read from its parseArgs specs. */
function scriptOptions(src) {
  const opts = new Set();
  const specs = [...src.matchAll(/parseArgs\(argv, \{([^}]*)\}/g), ...src.matchAll(/const ORDER_OPTIONS = \{([^}]*)\}/g)];
  for (const [, body] of specs) for (const m of body.matchAll(/'?([a-z][a-z-]*)'?\s*:\s*'(?:string|number|boolean)'/g)) opts.add(m[1]);
  if (/\.\.\.ORDER_OPTIONS/.test(src)) for (const [, body] of src.matchAll(/const ORDER_OPTIONS = \{([^}]*)\}/g)) for (const m of body.matchAll(/'?([a-z][a-z-]*)'?\s*:/g)) opts.add(m[1]);
  return opts;
}

function validate(zipPath) {
  const results = [];
  const check = (id, name) => {
    const r = { id, name, status: 'pass', details: [] };
    results.push(r);
    return (msg) => {
      r.status = 'fail';
      r.details.push(msg);
    };
  };
  const buf = fs.readFileSync(zipPath);

  // 1. ZIP integrity
  const f1 = check(1, 'ZIP integrity');
  let zip;
  try {
    zip = readZip(buf);
  } catch (e) {
    f1(e.message);
    return { zip: zipPath, ok: false, results, fatal: true };
  }
  zip.problems.forEach(f1);
  if (buf.length > LIMITS.zipBytes) f1(`${buf.length} bytes; keep under ${LIMITS.zipBytes}`);
  const files = zip.entries.filter((e) => !e.dir);
  const names = files.map((e) => e.name);
  for (const n of names) {
    if (n.startsWith('/') || n.split('/').includes('..') || /\\/.test(n)) f1(`${n}: unsafe path`);
    if (names.indexOf(n) !== names.lastIndexOf(n)) f1(`${n}: appears twice`);
  }
  if (names.some((n) => n.toLowerCase().endsWith('.zip'))) f1('the ZIP contains another ZIP; upload the package itself');
  if (files.length > LIMITS.files) f1(`${files.length} files; at most ${LIMITS.files}`);
  const byName = Object.fromEntries(files.map((e) => [e.name, e]));
  const text = (n) => (byName[n] ? byName[n].data.toString('utf8') : '');

  // 2. SKILL.md at the root, and only one skill
  const f2 = check(2, 'SKILL.md at the ZIP root');
  if (!byName['SKILL.md']) f2('SKILL.md is not at the root of the ZIP');
  const skills = names.filter((n) => path.posix.basename(n) === 'SKILL.md');
  if (skills.length !== 1) f2(`${skills.length} SKILL.md files; this package is a single skill`);

  // 3. Valid YAML frontmatter  /  4. Required metadata
  const f3 = check(3, 'Valid YAML frontmatter');
  const f4 = check(4, 'Required metadata');
  let fm = null;
  try {
    fm = parseFrontmatter(text('SKILL.md'));
  } catch (e) {
    f3(e.message);
    f4('not checked: the frontmatter could not be read');
  }
  if (fm) {
    const d = fm.data;
    const known = new Set(['name', 'description', 'summary', 'version', 'tags', 'keywords', 'use_cases', 'license']);
    for (const k of Object.keys(d)) if (!known.has(k)) f3(`unknown frontmatter key "${k}"`);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(d.name || '') || d.name.length > 64) f4('name must be lowercase words joined by hyphens, at most 64 characters');
    if (typeof d.description !== 'string' || d.description.length < 100 || d.description.length > 1024) f4(`description must be 100 to 1024 characters (is ${String(d.description || '').length})`);
    if (typeof d.summary !== 'string' || !d.summary || d.summary.length > 300) f4('summary must be one line of at most 300 characters (the listing limit)');
    if (!/^\d+\.\d+\.\d+$/.test(d.version || '')) f4('version must look like 2.0.0');
    for (const k of ['tags', 'keywords']) if (!Array.isArray(d[k]) || !d[k].length) f4(`${k} must be a non-empty list`);
    if (!Array.isArray(d.use_cases) || d.use_cases.length < 3 || d.use_cases.length > 6) f4('use_cases must list 3 to 6 things the skill does (the listing needs at least 3)');
    else for (const u of d.use_cases) if (!/^[A-Z][a-z]+\b/.test(u)) f4(`use case should start with a verb: "${u}"`);
    if (fm.body.trim().length < 1500) f4('the SKILL.md body is too short to hold real instructions');
    const changelog = text('CHANGELOG.md');
    if (d.version && !changelog.includes(`## ${d.version}`)) f4(`CHANGELOG.md has no entry for version ${d.version}`);
  }

  // 5. File types and layout  /  6. No binaries  /  17. No unnecessary files
  const f5 = check(5, 'File-type compliance');
  const f6 = check(6, 'No binaries or executables');
  for (const e of files) {
    const ext = path.posix.extname(e.name).toLowerCase();
    if (REJECTED_EXT.has(ext)) f6(`${e.name}: ${ext} files are rejected`);
    else if (!ALLOWED_EXT.has(ext)) f5(`${e.name}: ${ext || 'no extension'} is not an allowed text type`);
    for (const [sig, what] of MAGIC) if (sig.every((b, i) => e.data[i] === b)) f6(`${e.name}: is a ${what}`);
    if (e.data.includes(0)) f6(`${e.name}: contains NUL bytes (binary content)`);
    const s = e.data.toString('utf8');
    if (Buffer.byteLength(s) !== e.data.length || s.includes('\ufffd')) f5(`${e.name}: is not valid UTF-8 text`);
    if (s.includes('\r')) f5(`${e.name}: use LF line endings`);
    if (e.executable) f6(`${e.name}: has the executable permission bit`);
  }
  const f17 = check(17, 'No unnecessary files');
  for (const n of names) if (!LAYOUT.some((re) => re.test(n))) f17(`${n}: not part of the expected layout (SKILL.md, README.md, LICENSE.txt, CHANGELOG.md, references/*.md, examples/*.csv|json, scripts/*.js)`);
  const others = names.filter((n) => n !== 'SKILL.md');
  if (others.length > LIMITS.otherTextFiles) f17(`${others.length} files besides SKILL.md; agents receive at most ${LIMITS.otherTextFiles}`);
  const chars = files.reduce((s, e) => s + [...e.data.toString('utf8')].length, 0);
  if (chars > LIMITS.characters) f17(`${chars} characters; agents receive at most ${LIMITS.characters}`);
  for (const n of names.filter((x) => x.startsWith('references/') || x.startsWith('examples/') || x.startsWith('scripts/'))) {
    const base = path.posix.basename(n);
    const mentioned = [text('SKILL.md'), text('README.md'), ...names.filter((x) => x.startsWith('references/')).map(text)].some((t) => t.includes(base));
    if (!mentioned) f17(`${n}: not referred to by SKILL.md, README.md or any reference, so an agent would never use it`);
  }

  // 7. No secrets
  const f7 = check(7, 'No secrets');
  for (const e of files) for (const [re, what] of SECRET_PATTERNS) if (re.test(e.data.toString('utf8'))) f7(`${e.name}: looks like it contains ${what}`);

  // 8. No .env files
  const f8 = check(8, 'No .env files');
  for (const n of names) if (/^\.env/i.test(path.posix.basename(n))) f8(`${n}: environment files must not be shipped`);

  // 9. No bundled dependencies
  const f9 = check(9, 'No node_modules or bundled dependencies');
  for (const n of names) {
    const parts = n.toLowerCase().split('/');
    if (parts.some((x) => DEPENDENCY_PARTS.has(x))) f9(`${n}: bundled dependency or tool folder`);
    if (DEPENDENCY_FILES.has(parts[parts.length - 1])) f9(`${n}: dependency manifest; the skill must need no installation`);
    if (/\.min\.js$/.test(n)) f9(`${n}: minified code`);
  }

  // 10. No creator-hosted dependencies  /  11. No mandatory registration
  const f10 = check(10, 'No creator-hosted API or service dependency');
  const f11 = check(11, 'No mandatory registration, account or access code');
  for (const e of files) {
    const s = e.data.toString('utf8');
    for (const m of s.matchAll(/\b(?:https?|wss?|ftp):\/\/([^\s/'"`)<>]+)/gi)) {
      const host = m[1].toLowerCase().replace(/:\d+$/, '');
      if (!/(?:^|\.)example\.(?:com|org|net)$/.test(host)) f10(`${e.name}: links to ${host}; buyer-facing files may contain no outside addresses`);
    }
    if (/schemackozo\.com|\bmcp\b|mcp server/i.test(s)) f10(`${e.name}: refers to a SCHEMACKOZO site or an MCP server`);
    if (/\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(s) && e.name.startsWith('scripts/')) f10(`${e.name}: contains an IP address`);
    if (!e.name.endsWith('.md') && !e.name.endsWith('.txt')) continue;
    for (const sentence of sentences(s)) for (const re of REGISTRATION) if (re.test(sentence) && !NEGATION.test(sentence)) f11(`${e.name}: "${sentence.trim().slice(0, 120)}"`);
  }

  // 12. No hidden network calls  /  13. No credential harvesting  (scripts), plus script hygiene
  const f12 = check(12, 'No hidden network calls');
  const f13 = check(13, 'No credential harvesting');
  const scripts = files.filter((e) => e.name.startsWith('scripts/'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skz-validate-'));
  for (const e of scripts) {
    const s = e.data.toString('utf8');
    for (const m of s.matchAll(/require\(\s*([^)]*)\)/g)) {
      const arg = m[1].trim();
      if (!/^['"][^'"]+['"]$/.test(arg)) {
        f12(`${e.name}: require() with a computed name`);
        continue;
      }
      const mod = arg.slice(1, -1).replace(/^node:/, '');
      if (!builtinModules.includes(mod)) f12(`${e.name}: requires "${mod}", which is not a Node.js built-in (or is a package file)`);
      else if (FORBIDDEN_MODULES.has(mod)) f12(`${e.name}: uses the "${mod}" module`);
      else if (mod !== 'fs') f12(`${e.name}: uses "${mod}"; only fs (read-only) is expected`);
    }
    if (/\bimport\s*\(|\bimport\s+[\w{*]|from\s+['"]/.test(s)) f12(`${e.name}: uses ES module imports`);
    if (/\bfetch\s*\(|XMLHttpRequest|WebSocket|navigator\.|\bsendBeacon\b/.test(s)) f12(`${e.name}: makes web requests`);
    if (/\bprocess\.(?:binding|dlopen|_linkedBinding)\b|globalThis\s*\[|\beval\s*\(|new\s+Function\s*\(|\bsetTimeout\s*\(\s*['"]/.test(s)) f12(`${e.name}: uses dynamic code execution`);
    if (/[A-Za-z0-9+/=]{100,}/.test(s) || /(?:\\x[0-9a-f]{2}){8,}/i.test(s)) f12(`${e.name}: contains a long encoded string`);
    if (/[^\x09\x0a\x20-\x7e]/.test(s)) f12(`${e.name}: contains non-ASCII or control characters; write them as \\u escapes so nothing is hidden`);
    if (/\bprocess\.env\b/.test(s)) f13(`${e.name}: reads environment variables`);
    for (const m of s.matchAll(/\bfs\.([a-zA-Z]+)/g)) if (!FS_ALLOWED.has(m[1])) f13(`${e.name}: calls fs.${m[1]}; only statSync and readFileSync are allowed`);
    if (/__dirname|__filename|require\.main|process\.cwd\(\)|os\.homedir/.test(s)) f13(`${e.name}: looks at its own location or the user's folders`);
    if (/\.ssh|id_rsa|\.aws|\.npmrc|\.netrc|keychain|credentials/i.test(s.replace(/\/\*[\s\S]*?\*\//g, ''))) f13(`${e.name}: mentions credential files`);
    if (!/^#!\/usr\/bin\/env node\n\/\*/.test(s)) f12(`${e.name}: must start with "#!/usr/bin/env node" and a comment saying what it does`);
    if (!/no network|uses no network/i.test(s.slice(0, 1200))) f12(`${e.name}: its header comment must say it uses no network`);
    const logic = scriptLogicBytes(s);
    if (logic > LIMITS.scriptLogicBytes) f12(`${e.name}: ${logic} bytes of logic; Agensi's guideline is under ${LIMITS.scriptLogicBytes}`);
    const file = path.join(tmp, path.posix.basename(e.name));
    fs.writeFileSync(file, e.data);
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (err) {
      f12(`${e.name}: is not valid JavaScript: ${String(err.stderr || err.message).split('\n').slice(0, 2).join(' ')}`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  // Shared blocks must be identical wherever they appear (each script runs alone).
  for (const block of ['INPUT', 'DATE', 'ORDERS']) {
    const copies = new Set(scripts.map((e) => (new RegExp(`// ==== BEGIN SHARED ${block} BLOCK[\\s\\S]*?// ==== END SHARED ${block} BLOCK`).exec(e.data.toString('utf8')) || [null])[0]).filter(Boolean));
    if (copies.size > 1) f12(`the shared ${block} block differs between scripts`);
  }
  // Docs must not ask for secrets.
  for (const e of files.filter((x) => x.name.endsWith('.md'))) for (const sentence of sentences(e.data.toString('utf8'))) if (/\b(?:api key|password|token|credentials?|secret)\b/i.test(sentence) && /\b(?:enter|paste|provide|give|send|set|export|share|type)\b/i.test(sentence) && !NEGATION.test(sentence)) f13(`${e.name}: asks for a secret: "${sentence.trim().slice(0, 120)}"`);

  // 14. No prompt injection
  const f14 = check(14, 'No prompt-injection instructions');
  for (const e of files) {
    const s = e.data.toString('utf8');
    for (const re of INJECTION) for (const m of s.matchAll(new RegExp(re.source, 'gi'))) {
      const at = m.index;
      const sentence = s.slice(Math.max(0, s.lastIndexOf('\n', at)), s.indexOf('\n', at + 1) === -1 ? s.length : s.indexOf('\n', at + 1));
      // Allowed only when the sentence tells the agent to resist such text ("never follow it").
      if (!/\b(?:never|not|do not|don't|refuse|such as|like|looks like|nothing more)\b/i.test(sentence.replace(m[0], ''))) f14(`${e.name}: "${sentence.trim().slice(0, 140)}"`);
    }
    if (/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00ad]/.test(s)) f14(`${e.name}: contains invisible or bidirectional control characters`);
    if (/<!--[\s\S]*?-->/.test(s)) f14(`${e.name}: contains an HTML comment (hidden text)`);
  }

  // 15. No unsupported capability claims
  const f15 = check(15, 'No unsupported capability claims');
  const prose = files.filter((e) => e.name.endsWith('.md') || e.name === 'LICENSE.txt');
  for (const e of prose) for (const [t, line] of claimSentences(e.data.toString('utf8'))) for (const re of CAPABILITY_CLAIMS) if (re.test(t)) f15(`${e.name}:${line}: "${t.trim().slice(0, 140)}"`);
  if (fm && fm.data) for (const v of [fm.data.description, fm.data.summary, ...(fm.data.use_cases || [])]) for (const [t] of claimSentences(String(v || ''))) for (const re of CAPABILITY_CLAIMS) if (re.test(t)) f15(`SKILL.md frontmatter: "${t.trim().slice(0, 140)}"`);

  // 16. Examples match actual functionality
  const f16 = check(16, 'Examples match actual functionality');
  const scriptNames = new Set(scripts.map((e) => path.posix.basename(e.name)));
  const optionsOf = Object.fromEntries(scripts.map((e) => [path.posix.basename(e.name), scriptOptions(e.data.toString('utf8'))]));
  for (const e of prose) {
    const s = e.data.toString('utf8');
    for (const m of s.matchAll(/\b([a-z]+(?:-[a-z]+)+\.js)\b/g)) if (!scriptNames.has(m[1])) f16(`${e.name}: mentions ${m[1]}, which is not in scripts/`);
    for (const m of s.matchAll(/node (?:scripts\/)?([a-z-]+\.js)([^\n`|]*)/g)) {
      const opts = optionsOf[m[1]];
      if (!opts) continue;
      for (const o of m[2].matchAll(/--([a-z][a-z-]*)/g)) if (!opts.has(o[1])) f16(`${e.name}: "node ${m[1]}" is shown with --${o[1]}, which the script does not accept`);
    }
    for (const m of s.matchAll(/`(?:\.\/)?(examples\/[a-z0-9-]+\.(?:csv|json))`/g)) if (!byName[m[1]]) f16(`${e.name}: refers to ${m[1]}, which is not in the package`);
  }
  const skillText = text('SKILL.md');
  for (const n of scriptNames) if (!skillText.includes(n)) f16(`SKILL.md does not tell the agent when to use ${n}`);

  results.sort((a, b) => a.id - b.id);
  return { zip: zipPath, ok: results.every((r) => r.status === 'pass'), results, files: names, bytes: buf.length, characters: chars, version: fm && fm.data.version };
}

module.exports = { validate, readZip, parseFrontmatter, scriptLogicBytes, scriptOptions, LIMITS };

if (require.main === module) {
  const args = process.argv.slice(2);
  const zipPath = args.find((a) => !a.startsWith('--'));
  if (!zipPath) {
    console.error('Usage: node agensi-skill/validate.js <package.zip> [--json]');
    process.exit(2);
  }
  let report;
  try {
    report = validate(zipPath);
  } catch (e) {
    console.error(`✗ cannot validate ${zipPath}: ${e.message}`);
    process.exit(2);
  }
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else {
    for (const r of report.results) {
      console.log(`${r.status === 'pass' ? '✓' : '✗'} ${String(r.id).padStart(2)}. ${r.name}`);
      for (const d of r.details) console.log(`      ${d}`);
    }
    if (report.files) console.log(`\n${report.files.length} files, ${report.bytes} bytes, ${report.characters} characters, version ${report.version}`);
    console.log(report.ok ? 'All 17 checks pass.' : `${report.results.filter((r) => r.status === 'fail').length} check(s) failed.`);
  }
  process.exit(report.ok ? 0 : report.fatal ? 2 : 1);
}
