/**
 * Final error handler (SEC-17).
 * Clients receive a code, a safe message and the request ID — never a stack trace,
 * SQL error or internal path. Details are logged server-side under the same request ID.
 */
import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { AppError, sendError } from '../lib/http';
import logger, { errorForLog, safePath } from '../lib/logger';

export const notFoundHandler = (req: Request, res: Response) =>
  sendError(res, 'NOT_FOUND', `No route for ${req.method} ${safePath(req.originalUrl)}`);

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler = (err: any, req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return;

  if (err instanceof AppError) return sendError(res, err.code, err.message, err.details);

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') return sendError(res, 'PAYLOAD_TOO_LARGE', 'File is too large.');
    return sendError(res, 'VALIDATION_FAILED', 'Invalid upload.', { reason: err.code });
  }

  // body-parser errors
  if (err?.type === 'entity.too.large') return sendError(res, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  if (err?.type === 'entity.parse.failed') return sendError(res, 'VALIDATION_FAILED', 'Request body is not valid JSON.');

  // Errors raised by Express internals and serve-static carry an HTTP status (404 missing file, 403 dotfile, …).
  const httpStatus = Number(err?.status ?? err?.statusCode);
  if (httpStatus >= 400 && httpStatus < 500) {
    if (httpStatus === 404) return sendError(res, 'NOT_FOUND', 'Not found.');
    if (httpStatus === 403) return sendError(res, 'INSUFFICIENT_PERMISSION', 'Forbidden.');
    if (httpStatus === 413) return sendError(res, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
    return sendError(res, 'VALIDATION_FAILED', 'Bad request.');
  }

  // PostgreSQL constraint errors that reach here are reported generically.
  if (err?.code === '23505') return sendError(res, 'CONFLICT', 'A record with the same unique value already exists.');
  if (err?.code === '23503') return sendError(res, 'CONFLICT', 'The record is referenced by other data.');
  if (err?.code === '22P02' || err?.code === '23514') return sendError(res, 'VALIDATION_FAILED', 'Invalid value.');

  logger.error({ requestId: res.locals.requestId, path: safePath(req.originalUrl), err: errorForLog(err) }, 'Unhandled error');
  return sendError(res, 'INTERNAL_ERROR', 'An unexpected error occurred.');
};
