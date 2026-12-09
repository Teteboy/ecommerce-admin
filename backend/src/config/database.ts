/**
 * PostgreSQL access.
 *
 * - Connection settings come only from the validated config (no fallbacks, BUG-01 / SEC-04).
 * - `query` never logs SQL text or parameters (SEC-09).
 * - `withTransaction` runs a function inside BEGIN/COMMIT and always releases the client.
 */
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import config from './env';
import logger, { errorForLog } from '../lib/logger';

const pool = new Pool({
  connectionString: config.db.connectionString,
  host: config.db.connectionString ? undefined : config.db.host,
  port: config.db.connectionString ? undefined : config.db.port,
  database: config.db.connectionString ? undefined : config.db.database,
  user: config.db.connectionString ? undefined : config.db.user,
  password: config.db.connectionString ? undefined : config.db.password,
  ssl: config.db.ssl,
  max: config.db.poolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: config.db.connectionTimeoutMs,
});

// An idle client error (e.g. database restart) must not crash the process; the pool replaces the client.
pool.on('error', (err) => {
  logger.error({ err: errorForLog(err) }, 'Idle PostgreSQL client error');
});

/** Anything with a `query(text, params)` method: the pool helper or a transaction client. */
export interface Queryable {
  query: (text: string, params?: any[]) => Promise<QueryResult<any>>;
}

export const testConnection = async (): Promise<boolean> => {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch (err) {
    logger.error({ err: errorForLog(err) }, 'Database connection test failed');
    return false;
  }
};

export const query = async <R extends QueryResultRow = any>(text: string, params?: unknown[]): Promise<QueryResult<R>> => {
  const start = Date.now();
  const res = await pool.query<R>(text, params as any[]);
  const duration = Date.now() - start;
  if (duration > 1000) logger.warn({ durationMs: duration, rows: res.rowCount }, 'Slow query');
  return res;
};

/**
 * Runs `fn` in a transaction. Any thrown error rolls back. The client is always released.
 * Use `client.query` inside `fn` — calls to the module-level `query` run outside the transaction.
 */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      logger.error({ err: errorForLog(rollbackErr) }, 'Rollback failed');
    }
    throw err;
  } finally {
    client.release();
  }
}

export const closePool = () => pool.end();

export default pool;
