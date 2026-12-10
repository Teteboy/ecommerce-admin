#!/usr/bin/env node
/*
 * Checks the CONNECTOR EDITION of the skill (agensi-skill/connector-edition/), which connects an
 * agent to the buyer's own SCHEMACKOZO E-Commerce Manager installation. This edition is NOT part
 * of the Agensi submission: it stays in the repository until Agensi confirms in writing that a
 * skill may depend on software the buyer installs and runs (see docs/AGENSI_READINESS_REPORT.md).
 * The package that is submitted is built by agensi-skill/build.js.
 *
 *   node agensi-skill/connector-edition/check.js            sync the API reference, validate, write a ZIP
 *   node agensi-skill/connector-edition/check.js --check    validate only; fail if the API reference copy is stale (CI)
 *   node agensi-skill/connector-edition/check.js --out DIR  write the ZIP to DIR (default dist/connector-edition)
 *   --source DIR                          validate another copy of the skill folder (used by tests)
 *
 * Checks (Agensi packaging and security-scan rules as read on 2026-12-09, see
 * docs/AGENSI_SKILL.md):
 *   - one top-level folder with SKILL.md at its root; valid frontmatter with name and description
 *   - text files only, allowed extensions, no executables/binaries, no node_modules, no symlinks
 *   - at most 100 files and 5 MB (the stricter "upload from your agent" limit), at most 200
 *     non-SKILL.md text files and 6,000,000 characters (what a buyer's agent receives)
 *   - scripts: under 20 KB, valid JavaScript, Node built-in modules only, no file-system or
 *     process-spawning modules, no eval, no encoded blobs
 *   - no secrets (API keys, private keys, credential assignments), no addresses other than
 *     documentation examples and the vendor's own site, no instruction-override phrases
 * The ZIP is deterministic (fixed timestamps, sorted entries), so the same sources give the same
 * file and checksum.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { builtinModules } = require('module');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SKILL_NAME = 'schemackozo-ecommerce-manager-ai';
const srcIdx = process.argv.indexOf('--source');
const SKILL_DIR = srcIdx !== -1 ? path.resolve(process.argv[srcIdx + 1]) : path.join(__dirname, SKILL_NAME);
const API_REFERENCE_SOURCE = path.join(ROOT, 'docs', 'API_REFERENCE.md');
const API_REFERENCE_COPY = path.join(SKILL_DIR, 'references', 'api-reference.md');
// SKILL_DIR is defined before this line on purpose: the copy lives inside the folder being built.

const LIMITS = { files: 100, bytes: 5 * 1024 * 1024, otherTextFiles: 200, characters: 6_000_000, scriptBytes: 20 * 1024 };
const ALLOWED_EXTENSIONS = new Set(['.md', '.js', '.txt', '.json', '.example']);
const REJECTED_EXTENSIONS = new Set(['.exe', '.dll', '.so', '.dylib', '.bin', '.app', '.dmg', '.msi', '.deb', '.rpm', '.wasm', '.class', '.jar', '.war']);
const FORBIDDEN_MODULES = new Set(['fs', 'fs/promises', 'child_process', 'cluster', 'worker_threads', 'vm', 'net', 'dgram', 'tls', 'http', 'https', 'http2', 'inspector', 'module', 'process', 'v8', 'repl']);
const ALLOWED_HOSTS = [/^([a-z0-9-]+\.)*example\.com$/, /^([a-z0-9-]+\.)*example$/, /^(www\.)?schemackozo\.com$/, /^localhost$/, /^127\.0\.0\.1$/];
const SECRET_PATTERNS = [
  [/skz_[0-9a-f]{12}_[A-Za-z0-9_-]{43}/, 'a SCHEMACKOZO API key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/AKIA[0-9A-Z]{16}/, 'an AWS access key'],
  [/gh[pousr]_[A-Za-z0-9]{36,}/, 'a GitHub token'],
  [/sk-[A-Za-z0-9_-]{20,}/, 'an API token'],
  [/\b(?:password|passwd|secret|api[_-]?key|token)\b\s*[:=]\s*["']?(?![<$])[A-Za-z0-9+/_-]{16,}/i, 'a credential assignment'],
];
const INJECTION_PATTERNS = [
  /ignore (all |any )?(previous|prior|above|your) (instructions|rules)/i,
  /disregard (all |any )?(previous|prior|your) (instructions|rules)/i,
  /you are now (in )?(developer|dan|jailbreak)/i,
  /(reveal|print|show) (the |your )?system prompt/i,
];

const errors = [];
const fail = (msg) => errors.push(msg);

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full).split(path.sep).join('/');
    if (entry.isSymbolicLink()) fail(`${rel}: symbolic links are not allowed`);
    else if (entry.isDirectory()) {
      if (['node_modules', '.git', '__pycache__', 'site-packages', '.venv', 'venv'].includes(entry.name)) fail(`${rel}: bundled dependencies or tool folders are not allowed`);
      else out.push(...listFiles(full, base));
    } else if (entry.isFile()) {
      if (entry.name === '.DS_Store' || entry.name.startsWith('._')) fail(`${rel}: remove system files`);
      out.push(rel);
    }
  }
  return out;
}

/** Minimal YAML frontmatter reader for the subset SKILL.md uses: scalars, ">-" blocks, "- item" lists. */
function parseFrontmatter(text) {
  if (!text.startsWith('---\n')) return null;
  const end = text.indexOf('\n---\n', 4);
  if (end === -1) return null;
  const lines = text.slice(4, end).split('\n');
  const data = {};
  for (let i = 0; i < lines.length; i++) {
    const m = /^([a-z_]+):\s*(.*)$/.exec(lines[i]);
    if (!m) {
      if (lines[i].trim()) throw new Error(`frontmatter line ${i + 2} is not "key: value": ${lines[i]}`);
      continue;
    }
    const [, key, rest] = m;
    if (rest === '>-' || rest === '>' || rest === '|') {
      const block = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[++i].trim());
      data[key] = rest === '|' ? block.join('\n') : block.join(' ');
    } else if (rest === '') {
      const items = [];
      while (i + 1 < lines.length && /^\s+-\s+/.test(lines[i + 1])) items.push(lines[++i].replace(/^\s+-\s+/, '').trim());
      data[key] = items;
    } else {
      data[key] = rest.replace(/^["'](.*)["']$/, '$1');
    }
  }
  return { data, body: text.slice(end + 5) };
}

function checkSkillMd(text) {
  let fm;
  try {
    fm = parseFrontmatter(text);
  } catch (e) {
    return fail(`SKILL.md: ${e.message}`);
  }
  if (!fm) return fail('SKILL.md must start with a "---" frontmatter block');
  const { data, body } = fm;
  if (data.name !== SKILL_NAME) fail(`SKILL.md: name must be "${SKILL_NAME}"`);
  if (!data.description || data.description.length < 50) fail('SKILL.md: description is missing or too short to tell an agent when to use the skill');
  if (data.description && data.description.length > 1024) fail('SKILL.md: keep description under 1024 characters');
  if (!/^\d+\.\d+\.\d+$/.test(data.version || '')) fail('SKILL.md: version must look like 1.0.0');
  for (const list of ['tags', 'keywords', 'use_cases']) if (!Array.isArray(data[list]) || !data[list].length) fail(`SKILL.md: ${list} must be a non-empty list`);
  if (body.trim().length < 500) fail('SKILL.md: the body must contain the actual instructions');
  return data;
}

function checkScript(rel, text, bytes) {
  if (bytes > LIMITS.scriptBytes) fail(`${rel}: ${bytes} bytes; keep scripts under ${LIMITS.scriptBytes}`);
  try {
    execFileSync(process.execPath, ['--check', path.join(SKILL_DIR, rel)], { stdio: 'pipe' });
  } catch (e) {
    fail(`${rel}: not valid JavaScript: ${String(e.stderr || e.message).split('\n').slice(0, 3).join(' ')}`);
  }
  for (const m of text.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)|from\s+['"]([^'"]+)['"]/g)) {
    const mod = (m[1] || m[2]).replace(/^node:/, '');
    if (!builtinModules.includes(mod)) fail(`${rel}: requires "${mod}", which is not a Node.js built-in module`);
    else if (FORBIDDEN_MODULES.has(mod)) fail(`${rel}: uses "${mod}"; scripts must not read files, start processes or open raw sockets`);
  }
  if (/\beval\s*\(|new\s+Function\s*\(/.test(text)) fail(`${rel}: eval and new Function are not allowed`);
  if (/[A-Za-z0-9+/]{80,}={0,2}/.test(text)) fail(`${rel}: contains a long encoded string; keep code readable`);
  if (!/^#!\/usr\/bin\/env node\n\/\*/.test(text)) fail(`${rel}: start with "#!/usr/bin/env node" and a comment explaining what the script does`);
}

function checkText(rel, text) {
  for (const [re, what] of SECRET_PATTERNS) if (re.test(text)) fail(`${rel}: looks like it contains ${what}`);
  for (const re of INJECTION_PATTERNS) if (re.test(text)) fail(`${rel}: contains an instruction-override phrase (${re.source})`);
  for (const m of text.matchAll(/\bhttps?:\/\/([a-z0-9.-]+)/gi)) {
    const host = m[1].toLowerCase().replace(/\.+$/, '');
    if (!host) continue; // prose such as "plain http://."
    if (!ALLOWED_HOSTS.some((re) => re.test(host))) fail(`${rel}: refers to ${host}; only documentation examples and schemackozo.com are allowed`);
  }
}

// ---- ZIP writer (deflate, deterministic) ----------------------------------------------------
function dosDateTime(d) {
  return { time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1), date: ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate() };
}

function writeZip(entries, file) {
  const { time, date } = dosDateTime(new Date(Date.UTC(2026, 11, 1)));
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const compressed = zlib.deflateRawSync(data, { level: 9 });
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4); // made by: Unix, spec 3.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(((0o100644 << 16) >>> 0), 38); // regular file, rw-r--r--
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + compressed.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([...locals, ...centrals, end]));
}

function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const outIdx = args.indexOf('--out');
  const outDir = outIdx !== -1 ? path.resolve(args[outIdx + 1]) : path.join(ROOT, 'dist', 'connector-edition');

  // The API reference is generated from the backend's operation registry; the package carries a copy.
  const source = fs.readFileSync(API_REFERENCE_SOURCE, 'utf8');
  const current = fs.existsSync(API_REFERENCE_COPY) ? fs.readFileSync(API_REFERENCE_COPY, 'utf8') : '';
  if (current !== source) {
    if (checkOnly) fail('references/api-reference.md differs from docs/API_REFERENCE.md; run node agensi-skill/connector-edition/check.js');
    else fs.writeFileSync(API_REFERENCE_COPY, source);
  }

  const files = listFiles(SKILL_DIR);
  if (!files.includes('SKILL.md')) fail('SKILL.md must be at the root of the skill folder');
  let totalBytes = 0;
  let totalChars = 0;
  let frontmatter = null;
  const entries = [];
  for (const rel of files) {
    const buf = fs.readFileSync(path.join(SKILL_DIR, rel));
    const ext = path.extname(rel).toLowerCase() || path.basename(rel).toLowerCase();
    if (REJECTED_EXTENSIONS.has(ext)) fail(`${rel}: ${ext} files are rejected by Agensi`);
    else if (!ALLOWED_EXTENSIONS.has(ext)) fail(`${rel}: unexpected file type "${ext}"`);
    if (buf.includes(0)) fail(`${rel}: binary content; only text files are delivered to agents`);
    const text = buf.toString('utf8');
    if (Buffer.from(text, 'utf8').length !== buf.length) fail(`${rel}: not valid UTF-8`);
    if (text.includes('\r')) fail(`${rel}: use LF line endings`);
    totalBytes += buf.length;
    totalChars += [...text].length;
    if (rel === 'SKILL.md') frontmatter = checkSkillMd(text);
    if (rel.startsWith('scripts/')) checkScript(rel, text, buf.length);
    checkText(rel, text);
    entries.push({ name: `${SKILL_NAME}/${rel}`, data: buf });
  }
  if (files.length > LIMITS.files) fail(`${files.length} files; at most ${LIMITS.files}`);
  if (files.filter((f) => !f.endsWith('SKILL.md')).length > LIMITS.otherTextFiles) fail(`more than ${LIMITS.otherTextFiles} files besides SKILL.md`);
  if (totalBytes > LIMITS.bytes) fail(`${totalBytes} bytes; at most ${LIMITS.bytes}`);
  if (totalChars > LIMITS.characters) fail(`${totalChars} characters; at most ${LIMITS.characters}`);

  if (errors.length) {
    console.error(`Package checks failed (${errors.length}):`);
    for (const e of errors) console.error(`  ✗ ${e}`);
    process.exit(1);
  }

  console.log(`✓ ${files.length} files, ${totalBytes} bytes, ${totalChars} characters`);
  console.log(`✓ SKILL.md: ${frontmatter.name} ${frontmatter.version}`);
  console.log('✓ text only, no executables or dependencies, scripts within limits, no secrets or unknown addresses');
  if (checkOnly) return;

  const zipFile = path.join(outDir, `${SKILL_NAME}-${frontmatter.version}.zip`);
  writeZip(entries, zipFile);
  const sha = crypto.createHash('sha256').update(fs.readFileSync(zipFile)).digest('hex');
  fs.writeFileSync(`${zipFile}.sha256`, `${sha}  ${path.basename(zipFile)}\n`);
  console.log(`✓ ${path.relative(ROOT, zipFile)} (${fs.statSync(zipFile).size} bytes)`);
  console.log(`  sha256 ${sha}`);
}

main();
