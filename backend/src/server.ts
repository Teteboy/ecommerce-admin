/**
 * Process entry point. Configuration is validated on import of ./config/env;
 * the process exits before listening when required settings are missing (SEC-05).
 */
import config from './config/env';
import { createServer } from 'http';
import { createApp } from './app';
import { attachRealtime, closeRealtime } from './realtime';
import { closePool, testConnection } from './config/database';
import { ensureUploadRoot } from './lib/uploads';
import logger, { errorForLog } from './lib/logger';

async function start() {
  if (!(await testConnection())) {
    logger.fatal('Cannot connect to PostgreSQL. Check the database settings in .env.');
    process.exit(1);
  }
  ensureUploadRoot();

  const app = createApp();
  const server = createServer(app);
  attachRealtime(server);

  server.listen(config.port, () => {
    logger.info({ port: config.port, env: config.env }, 'SCHEMACKOZO E-Commerce Manager API listening');
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    server.close(async () => {
      await closeRealtime();
      await closePool();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (err) => logger.error({ err: errorForLog(err) }, 'Unhandled promise rejection'));

start().catch((err) => {
  logger.fatal({ err: errorForLog(err) }, 'Start-up failed');
  process.exit(1);
});
