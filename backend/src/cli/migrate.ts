/**
 * `npm run migrate` — applies pending migrations. Safe to run repeatedly.
 * It never creates or changes user accounts (SEC-03).
 */
import '../config/env';
import { runMigrations } from '../db/migrate';
import { closePool } from '../config/database';
import logger, { errorForLog } from '../lib/logger';

runMigrations()
  .then((applied) => {
    logger.info({ applied }, applied.length ? 'Migrations applied' : 'Database is up to date');
    process.stdout.write(applied.length ? `Applied: ${applied.join(', ')}\n` : 'Database is up to date.\n');
  })
  .catch((err) => {
    logger.error({ err: errorForLog(err) }, 'Migration failed');
    process.stderr.write(`Migration failed: ${(err as Error).message}\n`);
    process.exitCode = 1;
  })
  .finally(() => closePool());
