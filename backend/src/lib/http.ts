/**
 * HTTP helpers shared by all routes.
 *
 * Error response shape (backward compatible with the dashboard, which reads `message`):
 *   { success: false, message, error: { code, message, details? }, meta: { requestId } }
 */
import { NextFunction, Request, RequestHandler, Response } from 'express';
import { validationResult } from 'express-validator';

export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'INSUFFICIENT_PERMISSION'
  | 'NOT_FOUND'
  | 'VALIDATION_FAILED'
  | 'CONFLICT'
  | 'INVALID_TRANSITION'
  | 'INSUFFICIENT_STOCK'
  | 'RATE_LIMITED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'NOT_IMPLEMENTED'
  | 'INTERNAL_ERROR';

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  INSUFFICIENT_PERMISSION: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 400,
  CONFLICT: 409,
  INVALID_TRANSITION: 409,
  INSUFFICIENT_STOCK: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  NOT_IMPLEMENTED: 501,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message: string, readonly details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = STATUS[code];
  }
}

export function sendError(res: Response, code: ErrorCode, message: string, details?: unknown) {
  return res.status(STATUS[code]).json({
    success: false,
    message,
    error: { code, message, ...(details !== undefined ? { details } : {}) },
    meta: { requestId: res.locals.requestId },
  });
}

/** Wraps an async handler so rejected promises reach the error handler. */
export const asyncHandler =
  (fn: (req: any, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

const SENSITIVE_FIELDS = /password|token|secret|apikey/i;

/** express-validator result check. Never echoes the value of sensitive fields (SEC-16). */
export const validate: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const details = result.array().map((e: any) => ({
    field: e.path,
    location: e.location,
    message: e.msg,
    ...(e.path && !SENSITIVE_FIELDS.test(String(e.path)) ? { value: e.value } : {}),
  }));
  return sendError(res, 'VALIDATION_FAILED', 'Validation failed', details);
};

/** Converts PostgreSQL decimal strings to numbers rounded to cents for JSON output. */
export const money = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

export const toInt = (v: unknown, fallback = 0): number => {
  const n = parseInt(String(v), 10);
  return Number.isFinite(n) ? n : fallback;
};
