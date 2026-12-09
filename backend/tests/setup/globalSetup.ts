/** Recreates the test schema from the migrations before the suite runs. */
import { Client } from 'pg';
import path from 'path';

export default async function globalSetup() {
  require('./env');
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await client.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"').catch(() => undefined);
  await client.end();
  // Load the runner in a fresh module registry so its pool uses the test configuration.
  const { runMigrations } = require(path.resolve(__dirname, '../../src/db/migrate'));
  const { closePool } = require(path.resolve(__dirname, '../../src/config/database'));
  await runMigrations();
  await closePool();
}
