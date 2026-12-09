/**
 * Structured, sanitised logging (SEC-09).
 *
 * - JSON lines in production, readable output in development.
 * - Credentials are redacted by path. Never pass passwords, tokens, API keys,
 *   full request headers or request bodies to the logger.
 * - SQL text and parameters are never logged.
 */
import pino from 'pino';
import config from '../config/env';

export const REDACT_PATHS = [
  'password',
  'newPassword',
  'currentPassword',
  'password_hash',
  'passwordHash',
  'token',
  'apiKey',
  'secret',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.password_hash',
  '*.token',
  '*.apiKey',
  '*.secret',
  'headers.authorization',
  'headers.cookie',
  'headers["x-api-key"]',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
];

const usePretty = config.env === 'development' && process.stdout.isTTY;

export const logger = pino({
  level: config.isTest ? 'silent' : config.logLevel,
  base: { service: 'schemackozo-api' },
  redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  ...(usePretty ? { transport: { target: 'pino-pretty', options: { colorize: true } } } : {}),
});

/** Strips query strings, which may contain search terms such as customer e-mails. */
export function safePath(originalUrl: string): string {
  const q = originalUrl.indexOf('?');
  return q === -1 ? originalUrl : originalUrl.slice(0, q);
}

/** Reduces an unknown error to fields that are safe to log (no query parameters, no row values). */
export function errorForLog(err: unknown): Record<string, unknown> {
  if (err && typeof err === 'object') {
    const e = err as { name?: string; message?: string; code?: string; stack?: string; constraint?: string; table?: string };
    return {
      name: e.name,
      // pg error messages can embed values ("Key (email)=(x@y) already exists"); keep only the first clause.
      message: typeof e.message === 'string' ? e.message.split('DETAIL')[0].slice(0, 300) : undefined,
      code: e.code,
      constraint: e.constraint,
      table: e.table,
      stack: config.isProduction ? undefined : e.stack,
    };
  }
  return { message: String(err) };
}

export default logger;
