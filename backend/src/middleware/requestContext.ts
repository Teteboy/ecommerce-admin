/**
 * Request ID + access log (SEC-09).
 * Logs method, path WITHOUT query string, status and duration. No headers, no bodies.
 */
import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import logger, { safePath } from '../lib/logger';

const INCOMING_ID = /^[A-Za-z0-9._-]{8,64}$/;

export function requestContext(req: Request, res: Response, next: NextFunction) {
  const incoming = req.get('x-request-id');
  const requestId = incoming && INCOMING_ID.test(incoming) ? incoming : crypto.randomUUID();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    logger[level](
      { requestId, method: req.method, path: safePath(req.originalUrl), status: res.statusCode, durationMs: Math.round(durationMs) },
      'request',
    );
  });
  next();
}
