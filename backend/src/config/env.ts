/**
 * Central configuration.
 *
 * This module MUST be the first import of every entry point (server, CLI,
 * migration runner, tests). It loads `.env`, validates every setting and
 * exports a typed, frozen object. Nothing else in the code base reads
 * `process.env` directly.
 *
 * Start-up fails (process exits) when a required value is missing or unsafe,
 * so a misconfigured installation never runs with insecure defaults.
 */
import 'dotenv/config';
import { z } from 'zod';

/** Values that appeared in public examples or older versions and must never be accepted. */
const KNOWN_PLACEHOLDER_SECRETS = new Set([
  'your_super_secret_jwt_key_here',
  'change_me',
  'changeme',
  'secret',
  'jwt_secret',
  'replace-with-a-long-random-string',
]);

const csv = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

const booleanish = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const schema = z
  .object({
    NODE_ENV: z.enum(['production', 'development', 'test']).default('production'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    // Database: either DATABASE_URL or the individual DB_* values.
    DATABASE_URL: z.string().optional(),
    DB_HOST: z.string().optional(),
    DB_PORT: z.coerce.number().int().min(1).max(65535).default(5432),
    DB_NAME: z.string().optional(),
    DB_USER: z.string().optional(),
    DB_PASSWORD: z.string().optional(),
    DB_SSL: booleanish.default(false),
    DB_SSL_REJECT_UNAUTHORIZED: booleanish.default(true),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(200).default(20),
    DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).default(10000),

    // Authentication
    JWT_SECRET: z.string().optional(),
    JWT_EXPIRES_IN: z
      .string()
      .regex(/^\d+[smhd]$/, 'JWT_EXPIRES_IN must look like 30m, 8h or 1d')
      .default('8h'),
    JWT_ISSUER: z.string().default('schemackozo-ecommerce-manager'),
    JWT_AUDIENCE: z.string().default('schemackozo-dashboard'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),

    // HTTP
    CORS_ORIGINS: z.string().optional(),
    FRONTEND_URL: z.string().optional(), // legacy single-origin setting, still honoured
    TRUST_PROXY: z.string().default('false'),
    JSON_BODY_LIMIT: z.string().default('100kb'),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
    RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(1000),
    LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
    AI_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(100000).default(120),
    PUBLIC_API_URL: z.union([z.literal(''), z.string().url()]).optional(),

    // Uploads
    UPLOAD_PATH: z.string().default('./uploads'),
    MAX_FILE_SIZE: z.coerce.number().int().min(1024).max(50 * 1024 * 1024).default(5 * 1024 * 1024),
  })
  .superRefine((cfg, ctx) => {
    const hasUrl = !!cfg.DATABASE_URL;
    const hasParts = !!(cfg.DB_HOST && cfg.DB_NAME && cfg.DB_USER);
    if (!hasUrl && !hasParts) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'Set DATABASE_URL, or DB_HOST + DB_NAME + DB_USER (+ DB_PASSWORD).',
      });
    }

    const secret = cfg.JWT_SECRET ?? '';
    if (!secret) {
      ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'JWT_SECRET is required.' });
    } else if (Buffer.byteLength(secret, 'utf8') < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET must be at least 32 bytes. Generate one with: openssl rand -base64 48',
      });
    } else if (KNOWN_PLACEHOLDER_SECRETS.has(secret.toLowerCase())) {
      ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'JWT_SECRET is a known placeholder value.' });
    }
  });

export type Env = z.infer<typeof schema>;

export interface AppConfig {
  env: Env['NODE_ENV'];
  isProduction: boolean;
  isTest: boolean;
  port: number;
  logLevel: Env['LOG_LEVEL'];
  db: {
    connectionString?: string;
    host?: string;
    port: number;
    database?: string;
    user?: string;
    password?: string;
    ssl: false | { rejectUnauthorized: boolean };
    poolMax: number;
    connectionTimeoutMs: number;
  };
  jwt: { secret: string; expiresIn: string; issuer: string; audience: string };
  bcryptRounds: number;
  http: {
    corsOrigins: string[];
    trustProxy: boolean | number | string;
    jsonBodyLimit: string;
    rateLimitWindowMs: number;
    rateLimitMax: number;
    loginRateLimitMax: number;
    aiRateLimitPerMinute: number;
    publicApiUrl: string | null;
  };
  uploads: { path: string; maxFileSize: number };
}

function parseTrustProxy(value: string): boolean | number | string {
  if (value === 'true') return true;
  if (value === 'false' || value === '') return false;
  if (/^\d+$/.test(value)) return parseInt(value, 10);
  return value; // e.g. "loopback, 10.0.0.0/8"
}

export function buildConfig(source: NodeJS.ProcessEnv): AppConfig {
  const result = schema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues.map((i) => `  - ${i.path.join('.') || 'config'}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${details}`);
  }
  const e = result.data;

  const corsOrigins = csv(e.CORS_ORIGINS);
  if (corsOrigins.length === 0 && e.FRONTEND_URL) corsOrigins.push(e.FRONTEND_URL);
  if (corsOrigins.length === 0 && e.NODE_ENV !== 'production') corsOrigins.push('http://localhost:3002');

  return Object.freeze({
    env: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    isTest: e.NODE_ENV === 'test',
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    db: {
      connectionString: e.DATABASE_URL,
      host: e.DB_HOST,
      port: e.DB_PORT,
      database: e.DB_NAME,
      user: e.DB_USER,
      password: e.DB_PASSWORD,
      ssl: e.DB_SSL ? { rejectUnauthorized: e.DB_SSL_REJECT_UNAUTHORIZED } : (false as const),
      poolMax: e.DB_POOL_MAX,
      connectionTimeoutMs: e.DB_CONNECTION_TIMEOUT_MS,
    },
    jwt: {
      secret: e.JWT_SECRET as string,
      expiresIn: e.JWT_EXPIRES_IN,
      issuer: e.JWT_ISSUER,
      audience: e.JWT_AUDIENCE,
    },
    bcryptRounds: e.NODE_ENV === 'test' ? 10 : e.BCRYPT_ROUNDS,
    http: {
      corsOrigins,
      trustProxy: parseTrustProxy(e.TRUST_PROXY),
      jsonBodyLimit: e.JSON_BODY_LIMIT,
      rateLimitWindowMs: e.RATE_LIMIT_WINDOW_MS,
      rateLimitMax: e.RATE_LIMIT_MAX,
      loginRateLimitMax: e.LOGIN_RATE_LIMIT_MAX,
      aiRateLimitPerMinute: e.AI_RATE_LIMIT_PER_MINUTE,
      publicApiUrl: e.PUBLIC_API_URL ? e.PUBLIC_API_URL.replace(/\/$/, '') : null,
    },
    uploads: { path: e.UPLOAD_PATH, maxFileSize: e.MAX_FILE_SIZE },
  });
}

let config: AppConfig;
try {
  config = buildConfig(process.env);
} catch (err) {
  // Logger is not available yet (it depends on config). Write a plain message and stop.
  process.stderr.write(`\n${(err as Error).message}\n\nSee backend/.env.example and docs/ENVIRONMENT_CONFIGURATION.md.\n\n`);
  process.exit(1);
}

export default config;
