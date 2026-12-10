#!/usr/bin/env node
/*
 * Repository tool (not shipped): copies the blocks in agensi-skill/shared/ into the scripts of the
 * skill, between their "BEGIN/END SHARED <NAME> BLOCK" markers (input-block.js -> INPUT,
 * date-block.js -> DATE, orders-block.js -> ORDERS). A script carries only the blocks whose markers it contains.
 *
 * Agensi runs each script on its own from a temporary file, so a script cannot load a shared
 * module from the package. Each script therefore carries the same input-handling code. This tool
 * keeps the copies identical; `--check` fails when one differs (used by CI and the tests).
 *
 *   node agensi-skill/sync-shared.js           update the scripts
 *   node agensi-skill/sync-shared.js --check   fail if any script is out of date
 */
'use strict';

const fs = require('fs');
const path = require('path');

const SCRIPTS_DIR = path.join(__dirname, 'schemackozo-ecommerce-manager-ai', 'scripts');
const BLOCKS = [
  ['INPUT', path.join(__dirname, 'shared', 'input-block.js'), true],
  ['DATE', path.join(__dirname, 'shared', 'date-block.js'), false],
  ['ORDERS', path.join(__dirname, 'shared', 'orders-block.js'), false],
].map(([name, file, required]) => ({ name, required, text: fs.readFileSync(file, 'utf8').trimEnd() }));

const check = process.argv.includes('--check');
let stale = 0;

function replaceBlock(text, { name, text: block }) {
  const begin = text.indexOf(`// ==== BEGIN SHARED ${name} BLOCK`);
  const endMarker = text.indexOf(`// ==== END SHARED ${name} BLOCK`);
  if (begin === -1 || endMarker === -1) return null;
  const end = text.indexOf('\n', endMarker) === -1 ? text.length : text.indexOf('\n', endMarker);
  return text.slice(0, begin) + block + text.slice(end);
}

for (const name of fs.readdirSync(SCRIPTS_DIR).filter((f) => f.endsWith('.js')).sort()) {
  const file = path.join(SCRIPTS_DIR, name);
  const text = fs.readFileSync(file, 'utf8');
  let updated = text;
  for (const block of BLOCKS) {
    const next = replaceBlock(updated, block);
    if (next === null && block.required) {
      console.error(`✗ ${name}: SHARED ${block.name} BLOCK markers not found`);
      process.exitCode = 1;
    } else if (next !== null) updated = next;
  }
  if (updated !== text) {
    stale++;
    if (check) console.error(`✗ ${name}: a shared block differs from agensi-skill/shared/; run node agensi-skill/sync-shared.js`);
    else {
      fs.writeFileSync(file, updated);
      console.log(`updated ${name}`);
    }
  }
}
if (check && stale) process.exitCode = 1;
else if (!stale) console.log('✓ shared blocks are identical in every script');
