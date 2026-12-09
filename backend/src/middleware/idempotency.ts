/**
 * Idempotency for AI write operations (master prompt §6.5).
 *
 * The client sends `Idempotency-Key: <unique string>`. The first request is processed and its
 * response stored for 24 hours. A retry with the same key and the same request replays that
 * response without doing the work again. The same key with a different request is refused (409),
 * and so is a retry that arrives while the first request is still running.
 * Server errors (5xx) are not stored, so the client can retry them.
 */
import crypto from 'crypto';
import { NextFunction, Response } from 'express';
import { query } from '../config/database';
import { sendError } from '../lib/http';
import logger, { errorForLog } from '../lib/logger';
import { AiRequest } from './apiKeyAuth';

const KEY_FORMAT = /^[A-Za-z0-9._:-]{8,255}$/;

export const idempotency = (mode: 'required' | 'optional') => async (req: AiRequest, res: Response, next: NextFunction) => {
  const key = req.get('idempotency-key');
  if (!key) {
    if (mode === 'required') {
      return sendError(res, 'VALIDATION_FAILED', 'This operation requires an Idempotency-Key header (8–255 characters, e.g. a UUID).');
    }
    return next();
  }
  if (!KEY_FORMAT.test(key)) return sendError(res, 'VALIDATION_FAILED', 'Idempotency-Key must be 8–255 characters: letters, digits, . _ : -');
  const apiKeyId = req.apiKey!.id;
  const requestHash = crypto
    .createHash('sha256')
    .update(`${req.method} ${req.baseUrl}${req.path}\n${JSON.stringify(req.body ?? null)}`)
    .digest('hex');

  try {
    await query(`DELETE FROM idempotency_keys WHERE created_at < CURRENT_TIMESTAMP - INTERVAL '24 hours'`);
    const inserted = await query(
      `INSERT INTO idempotency_keys (api_key_id, idempotency_key, request_hash) VALUES ($1, $2, $3)
       ON CONFLICT (api_key_id, idempotency_key) DO NOTHING RETURNING 1`,
      [apiKeyId, key, requestHash],
    );
    if (!inserted.rowCount) {
      const prior = (
        await query('SELECT request_hash, status, response_status, response_body FROM idempotency_keys WHERE api_key_id = $1 AND idempotency_key = $2', [
          apiKeyId,
          key,
        ])
      ).rows[0];
      if (!prior) return sendError(res, 'CONFLICT', 'Idempotency record disappeared; retry the request.');
      if (prior.request_hash !== requestHash) {
        return sendError(res, 'CONFLICT', 'This Idempotency-Key was already used for a different request.', { reason: 'IDEMPOTENCY_KEY_REUSED' });
      }
      if (prior.status !== 'completed') {
        return sendError(res, 'CONFLICT', 'A request with this Idempotency-Key is still being processed. Retry shortly.', { reason: 'IDEMPOTENCY_IN_PROGRESS' });
      }
      res.setHeader('Idempotent-Replayed', 'true');
      const body = prior.response_body;
      if (body?.meta) body.meta.requestId = res.locals.requestId;
      return res.status(prior.response_status).json(body);
    }
  } catch (err) {
    return next(err);
  }

  // Capture the response of the first request.
  const originalJson = res.json.bind(res);
  res.json = (body: unknown) => {
    const status = res.statusCode;
    const done =
      status >= 500
        ? query('DELETE FROM idempotency_keys WHERE api_key_id = $1 AND idempotency_key = $2', [apiKeyId, key])
        : query(
            `UPDATE idempotency_keys SET status = 'completed', response_status = $3, response_body = $4::jsonb
             WHERE api_key_id = $1 AND idempotency_key = $2`,
            [apiKeyId, key, status, JSON.stringify(body)],
          );
    // Send only after the outcome is stored, so an immediate retry sees the completed record.
    done
      .catch((err) => logger.error({ err: errorForLog(err) }, 'Could not store idempotent response'))
      .finally(() => originalJson(body));
    return res;
  };
  next();
};
