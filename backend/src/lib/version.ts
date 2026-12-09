/** Application version from package.json (works for `node dist/...` and ts-node alike). */
import fs from 'fs';
import path from 'path';

function readVersion(): string {
  for (const dir of [path.resolve(__dirname, '../..'), path.resolve(__dirname, '../../..')]) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      if (pkg?.version) return String(pkg.version);
    } catch {
      // try the next candidate
    }
  }
  return '0.0.0';
}

export const APP_VERSION = readVersion();
