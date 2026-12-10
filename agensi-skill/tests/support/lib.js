/* Test support (not shipped): build the package into a temporary folder and extract it. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { readZip } = require('../../validate');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const BUILD = path.join(__dirname, '..', '..', 'build.js');
const tmp = (p = 'skz-') => fs.mkdtempSync(path.join(os.tmpdir(), p));

/** Builds the ZIP into a fresh folder and returns its path. */
function buildZip() {
  const out = tmp('skz-dist-');
  execFileSync(process.execPath, [BUILD, '--out', out], { stdio: 'pipe' });
  return path.join(out, 'schemackozo-ecommerce-manager-ai.zip');
}

/** Extracts a ZIP with the validator's reader (CRC-checked) into a fresh folder. */
function extract(zipFile) {
  const dir = tmp('skz-pkg-');
  const { entries, problems } = readZip(fs.readFileSync(zipFile));
  if (problems.length) throw new Error(problems.join('; '));
  for (const e of entries.filter((x) => !x.dir)) {
    const file = path.join(dir, e.name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, e.data);
  }
  return dir;
}

module.exports = { ROOT, tmp, buildZip, extract };
