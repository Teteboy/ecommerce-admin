/**
 * Versioned, forward-only migration runner (DB-01).
 *
 * - Migrations are `src/db/migrations/NNNN_name.sql`, applied in order.
 * - Applied versions are recorded in `schema_migrations` with a checksum.
 * - Each migration runs in its own transaction; any error rolls it back and stops.
 * - A migration that was already applied is never re-run, and a changed file is reported.
 * - Existing installations created by the old `createTables.sql` are detected
 *   (tables present, no `schema_migrations`) and `0001_baseline` is recorded as applied
 *   without executing it, so no data is touched.
 * - This runner never creates or modifies user accounts.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import pool from '../config/database';
import logger, { errorForLog } from '../lib/logger';

const MIGRATIONS_DIR = path.resolve(__dirname, 'migrations');
// Serialises concurrent runners (e.g. two containers starting at once).
const ADVISORY_LOCK_KEY = 482_910_337;

export interface MigrationFile {
  version: string;
  name: string;
  file: string;
  checksum: string;
  sql: string;
}

export function listMigrations(dir = MIGRATIONS_DIR): MigrationFile[] {
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((file) => {
      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      return {
        version: file.slice(0, 4),
        name: file.replace(/\.sql$/, ''),
        file,
        sql,
        checksum: crypto.createHash('sha256').update(sql).digest('hex'),
      };
    });
}

export async function runMigrations(options: { dir?: string } = {}): Promise<string[]> {
  const migrations = listMigrations(options.dir);
  const applied: string[] = [];
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);

    const hasTable = await client.query(`SELECT to_regclass('public.schema_migrations') AS t`);
    if (!hasTable.rows[0].t) {
      const legacy = await client.query(`SELECT to_regclass('public.users') AS t`);
      await client.query(`
        CREATE TABLE schema_migrations (
          version VARCHAR(4) PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          checksum CHAR(64) NOT NULL,
          applied_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`);
      const baseline = migrations.find((m) => m.version === '0001');
      if (legacy.rows[0].t && baseline) {
        await client.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [
          baseline.version,
          baseline.name,
          baseline.checksum,
        ]);
        logger.info('Existing database detected: recorded 0001_baseline as applied without executing it');
      }
    }

    const done = await client.query<{ version: string; checksum: string }>('SELECT version, checksum FROM schema_migrations');
    const doneMap = new Map(done.rows.map((r) => [r.version, r.checksum]));

    for (const m of migrations) {
      const previous = doneMap.get(m.version);
      if (previous) {
        if (previous !== m.checksum && m.version !== '0001') {
          logger.warn({ migration: m.name }, 'Applied migration file has changed since it was applied; it will NOT be re-run');
        }
        continue;
      }
      logger.info({ migration: m.name }, 'Applying migration');
      try {
        await client.query('BEGIN');
        await client.query(m.sql);
        await client.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [
          m.version,
          m.name,
          m.checksum,
        ]);
        await client.query('COMMIT');
        applied.push(m.name);
      } catch (err) {
        await client.query('ROLLBACK');
        logger.error({ migration: m.name, err: errorForLog(err) }, 'Migration failed and was rolled back');
        throw err;
      }
    }
    return applied;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}
