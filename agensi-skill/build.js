#!/usr/bin/env node
/*
 * Builds the Agensi submission package of the SCHEMACKOZO E-Commerce Manager AI skill.
 * Repository tool only: it is not part of the package.
 *
 *   node agensi-skill/build.js            check the shared blocks, write the ZIP, validate it
 *   node agensi-skill/build.js --out DIR  write to DIR instead of dist/agensi
 *
 * Output: dist/agensi/schemackozo-ecommerce-manager-ai.zip, with SKILL.md at the root of the
 * ZIP (no wrapping folder, no nested ZIP), plus a .sha256 file. The ZIP is deterministic: sorted
 * entries, fixed timestamps and permissions. The same sources therefore always give the same
 * bytes and checksum, and a build can be checked against the submitted file.
 * The ZIP is validated after writing (agensi-skill/validate.js); if any check fails, the ZIP is
 * deleted and the build exits with code 1.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { validate } = require('./validate');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(__dirname, 'schemackozo-ecommerce-manager-ai');
const NAME = 'schemackozo-ecommerce-manager-ai';
const outIdx = process.argv.indexOf('--out');
const OUT = outIdx !== -1 ? path.resolve(process.argv[outIdx + 1]) : path.join(ROOT, 'dist', 'agensi');
const ZIP_DATE = new Date(Date.UTC(2026, 11, 10, 0, 0, 0));

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`${full}: symbolic links are not packaged`);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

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

function writeZip(entries, file) {
  const d = ZIP_DATE;
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const date = ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const body = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    parts.push(local, nameBuf, body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(0x031e, 4); // made by Unix
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10);
    c.writeUInt16LE(time, 12);
    c.writeUInt16LE(date, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(body.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE((0o100644 << 16) >>> 0, 38); // regular file, rw-r--r--, never executable
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([...parts, ...central, end]));
}

function main() {
  // Each script must carry identical copies of the shared blocks (Agensi runs scripts alone).
  execFileSync(process.execPath, [path.join(__dirname, 'sync-shared.js'), '--check'], { stdio: 'inherit' });

  const files = listFiles(SOURCE);
  const entries = files.map((rel) => ({ name: rel, data: fs.readFileSync(path.join(SOURCE, rel)) }));
  fs.mkdirSync(OUT, { recursive: true });
  for (const old of fs.readdirSync(OUT)) if (/^schemackozo-ecommerce-manager-ai.*\.zip(\.sha256)?$/.test(old)) fs.rmSync(path.join(OUT, old)); // no stale packages to upload by mistake
  const zipFile = path.join(OUT, `${NAME}.zip`);
  writeZip(entries, zipFile);

  const report = validate(zipFile);
  for (const r of report.results) {
    console.log(`${r.status === 'pass' ? '✓' : '✗'} ${String(r.id).padStart(2)}. ${r.name}`);
    for (const d of r.details) console.log(`      ${d}`);
  }
  if (!report.ok) {
    fs.rmSync(zipFile, { force: true });
    console.error('\nValidation failed: the ZIP was deleted.');
    process.exit(1);
  }
  const sha = crypto.createHash('sha256').update(fs.readFileSync(zipFile)).digest('hex');
  fs.writeFileSync(`${zipFile}.sha256`, `${sha}  ${path.basename(zipFile)}\n`);
  console.log(`\n✓ ${path.relative(ROOT, zipFile)}: ${report.files.length} files, ${report.bytes} bytes, version ${report.version}`);
  console.log(`  sha256 ${sha}`);
}

module.exports = { writeZip, listFiles };
if (require.main === module) main();
