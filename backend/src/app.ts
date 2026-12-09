/**
 * Express application factory. `server.ts` starts it; tests import it directly.
 *
 * Route protection model (SEC-01):
 *   Every router under /api is mounted behind `authenticateToken`, except the routes listed in
 *   PUBLIC_ROUTES. A test enumerates the registered routes and asserts that every other route
 *   answers 401 without credentials.
 */
import config from './config/env';
import path from 'path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import analyticsRoutes from './routes/analytics';
import uploadRoutes from './routes/upload';
import categoryRoutes from './routes/categories';
import productRoutes from './routes/products';
import orderRoutes from './routes/orders';
import customerRoutes from './routes/customers';
import inventoryRoutes from './routes/inventory';
import settingsRoutes from './routes/settings';
import aiKeyRoutes from './routes/aiKeys';
import aiRoutes from './routes/v1/ai';

import { authenticateToken } from './middleware/auth';
import { requestContext } from './middleware/requestContext';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { sendError } from './lib/http';
import { uploadRoot } from './lib/uploads';

/** The only routes reachable without a dashboard session. */
export const PUBLIC_ROUTES = ['GET /api/health', 'POST /api/auth/login'] as const;

/** Routes under this prefix authenticate with API keys instead of dashboard sessions. */
export const API_KEY_PREFIX = '/api/v1/ai';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.http.trustProxy);

  app.use(requestContext);
  app.use(
    helmet({
      // Product images are displayed by the dashboard, which may be served from another origin.
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(
    cors({
      origin: config.http.corsOrigins,
      credentials: false,
      exposedHeaders: ['X-Request-Id'],
    }),
  );

  const apiLimiter = rateLimit({
    windowMs: config.http.rateLimitWindowMs,
    limit: config.http.rateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => sendError(res, 'RATE_LIMITED', 'Too many requests. Please try again later.'),
  });
  app.use('/api/', apiLimiter);

  app.use(express.json({ limit: config.http.jsonBodyLimit }));
  app.use(express.urlencoded({ extended: false, limit: config.http.jsonBodyLimit }));

  // Product images only (uploads are restricted to validated images, see lib/uploads.ts).
  app.use(
    '/uploads',
    express.static(uploadRoot(), {
      index: false,
      dotfiles: 'deny',
      fallthrough: false,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      },
    }),
  );

  // Public routes
  app.get('/api/health', (_req, res) => {
    res.json({ success: true, data: { status: 'ok', timestamp: new Date().toISOString() } });
  });
  app.use('/api/auth', authRoutes); // login is public; every other /auth route authenticates itself

  // AI integration API: API keys only, with its own per-key rate limit (dashboard JWTs are not accepted).
  app.use(API_KEY_PREFIX, aiRoutes);

  // Everything below requires a valid dashboard session (default deny).
  app.use('/api', authenticateToken);
  app.use('/api/users', userRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/upload', uploadRoutes);
  app.use('/api/categories', categoryRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/inventory', inventoryRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/ai-keys', aiKeyRoutes);

  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const projectRoot = path.resolve(__dirname, '..');
