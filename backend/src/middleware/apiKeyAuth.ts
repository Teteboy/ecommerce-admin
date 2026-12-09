/**
 * Authentication and authorisation for /api/v1/ai.
 *
 * The key is accepted from `Authorization: Bearer skz_…` or `X-API-Key: skz_…`.
 * Dashboard JWTs are NOT accepted here, and API keys are not accepted by the dashboard API.
 * Failed attempts and scope denials are written to the audit log (without the key).
 */
import { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import config from '../config/env';
import { sendError } from '../lib/http';
import { writeAudit } from '../lib/audit';
import { authenticateKey, AuthenticatedKey } from '../services/apiKeyService';
import { Scope } from '../ai/scopes';

export interface AiRequest extends Request {
  apiKey?: AuthenticatedKey;
}

const MESSAGES: Record<string, string> = {
  malformed: 'API key is missing or malformed. Send it as "Authorization: Bearer skz_…".',
  unknown: 'API key is not valid.',
  revoked: 'API key has been revoked.',
  expired: 'API key has expired.',
  ip_not_allowed: 'API key is not allowed from this IP address.',
  creator_inactive: 'API key is no longer valid because the administrator who issued it is inactive. Issue a new key.',
};

export function presentedKey(req: Request): string | null {
  const header = req.headers.authorization;
  if (header) {
    const [scheme, value] = header.split(' ');
    if (scheme?.toLowerCase() === 'bearer' && value) return value.trim();
  }
  const x = req.get('x-api-key');
  return x ? x.trim() : null;
}

export const authenticateApiKey = async (req: AiRequest, res: Response, next: NextFunction) => {
  try {
    const presented = presentedKey(req);
    if (!presented) return sendError(res, 'UNAUTHENTICATED', MESSAGES.malformed);
    const result = await authenticateKey(presented, req.ip);
    if (!result.key) {
      if (result.keyId) {
        await writeAudit({
          actor: { type: 'api_key', id: result.keyId },
          action: 'ai.auth',
          outcome: 'denied',
          details: { reason: result.reason },
          req,
        });
      }
      return sendError(res, 'UNAUTHENTICATED', MESSAGES[result.reason ?? 'unknown']);
    }
    req.apiKey = result.key;
    res.locals.apiKeyId = result.key.id;
    next();
  } catch (err) {
    next(err);
  }
};

export const requireScope = (scope: Scope) => async (req: AiRequest, res: Response, next: NextFunction) => {
  if (!req.apiKey) return sendError(res, 'UNAUTHENTICATED', MESSAGES.malformed);
  if (req.apiKey.scopes.includes(scope)) return next();
  await writeAudit({
    actor: { type: 'api_key', id: req.apiKey.id, label: req.apiKey.name },
    action: 'ai.scope',
    outcome: 'denied',
    details: { required: scope, method: req.method, path: req.baseUrl + req.route?.path },
    req,
  });
  return sendError(res, 'INSUFFICIENT_PERMISSION', `This API key does not have the "${scope}" permission.`, { requiredScope: scope });
};

/** Per-key limit; falls back to the client address for unauthenticated requests. */
export const aiRateLimit = rateLimit({
  windowMs: 60_000,
  limit: config.http.aiRateLimitPerMinute,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (res_key(req) ? `key:${res_key(req)}` : `ip:${req.ip}`),
  handler: (_req, res) => sendError(res, 'RATE_LIMITED', 'Too many requests for this API key. Wait a minute and retry.'),
});

function res_key(req: Request): string | undefined {
  return (req as AiRequest).apiKey?.id;
}
