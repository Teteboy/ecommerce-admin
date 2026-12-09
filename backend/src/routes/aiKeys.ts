/**
 * Dashboard management of AI integration credentials (admin+, dashboard session required).
 * Mounted at /api/ai-keys. The full key is returned only by create and rotate.
 */
import express, { Response } from 'express';
import { body, param, query as q } from 'express-validator';
import config from '../config/env';
import { query, withTransaction } from '../config/database';
import { AuthRequest, requireAdmin } from '../middleware/auth';
import { asyncHandler, validate } from '../lib/http';
import { userActor, writeAudit } from '../lib/audit';
import { createKey, getKey, listKeys, revokeKey, rotateKey } from '../services/apiKeyService';
import { ALL_SCOPES, READ_ONLY_SCOPES, SCOPES } from '../ai/scopes';
import { API_VERSION, OPERATIONS } from '../ai/operations';
import { buildOpenApi } from '../ai/openapi';

const router = express.Router();
router.use(requireAdmin);

/** Everything the AI Integration page needs besides the key list. */
router.get(
  '/meta',
  asyncHandler(async (req, res) => {
    const usage = await query(
      `SELECT COUNT(*) FILTER (WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP))::int AS active,
              MAX(last_used_at) AS last_activity
       FROM api_keys`,
    );
    const base = config.http.publicApiUrl ?? `${req.protocol}://${req.get('host')}`;
    res.json({
      success: true,
      data: {
        apiVersion: API_VERSION,
        baseUrl: `${base}/api/v1/ai`,
        baseUrlIsConfigured: !!config.http.publicApiUrl,
        rateLimitPerMinute: config.http.aiRateLimitPerMinute,
        activeKeys: usage.rows[0].active,
        lastActivity: usage.rows[0].last_activity,
        scopes: ALL_SCOPES.map((s) => ({ scope: s, description: SCOPES[s], readOnly: READ_ONLY_SCOPES.includes(s) })),
        operations: OPERATIONS.map((o) => ({
          id: o.id,
          method: o.method.toUpperCase(),
          path: `/api/v1/ai${o.path.replace(/:(\w+)/g, '{$1}')}`,
          summary: o.summary,
          description: o.description,
          scope: o.scope,
          idempotency: o.idempotency,
          confirmation: o.confirmation ?? null,
          fields: o.fields.map((f) => ({
            name: f.name,
            in: f.in,
            type: f.type,
            required: !!f.required,
            description: f.description,
            ...(f.enum ? { enum: f.enum } : {}),
          })),
        })),
      },
    });
  }),
);

router.get('/openapi.json', (_req, res) => {
  res.json(buildOpenApi());
});

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: await listKeys() });
  }),
);

/** Recent AI API activity (from the audit log; never contains keys). */
router.get(
  '/activity',
  q('limit').optional().isInt({ min: 1, max: 200 }).toInt(),
  validate,
  asyncHandler(async (req, res) => {
    const r = await query(
      `SELECT a.occurred_at, a.action, a.outcome, a.target_type, a.target_id, a.details, k.name AS key_name, k.prefix
       FROM audit_log a LEFT JOIN api_keys k ON k.id = a.actor_id
       WHERE a.actor_type = 'api_key' OR a.action LIKE 'ai_key.%'
       ORDER BY a.occurred_at DESC, a.id DESC LIMIT $1`,
      [(req.query.limit as unknown as number) || 50],
    );
    res.json({ success: true, data: r.rows });
  }),
);

router.get(
  '/:id',
  param('id').isUUID(),
  validate,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await getKey(req.params.id) });
  }),
);

router.post(
  '/',
  body('name').isString(),
  body('scopes').isArray({ min: 1, max: ALL_SCOPES.length }),
  body('scopes.*').isString(),
  body('expiresAt').optional({ values: 'null' }).isISO8601(),
  body('allowedIps').optional({ values: 'null' }).isArray({ max: 50 }),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const result = await withTransaction(async (db) => {
      const r = await createKey(req.body, req.user!.id, db);
      await writeAudit(
        {
          actor: userActor(req),
          action: 'ai_key.created',
          targetType: 'api_key',
          targetId: r.record.id,
          details: { name: r.record.name, prefix: r.record.prefix, scopes: r.record.scopes, expiresAt: r.record.expiresAt, allowedIps: r.record.allowedIps },
          req,
        },
        db,
      );
      return r;
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({
      success: true,
      message: 'Copy the key now. It will not be shown again.',
      data: { key: result.key, apiKey: result.record },
    });
  }),
);

router.post(
  '/:id/revoke',
  param('id').isUUID(),
  body('reason').optional().isString().isLength({ max: 200 }),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const record = await withTransaction(async (db) => {
      const r = await revokeKey(req.params.id, req.user!.id, req.body.reason ?? null, db);
      await writeAudit({ actor: userActor(req), action: 'ai_key.revoked', targetType: 'api_key', targetId: r.id, details: { prefix: r.prefix, reason: req.body.reason ?? null }, req }, db);
      return r;
    });
    res.json({ success: true, message: 'Key revoked. Agents using it are refused from now on.', data: record });
  }),
);

router.post(
  '/:id/rotate',
  param('id').isUUID(),
  body('graceHours').optional().isInt({ min: 0, max: 168 }).toInt(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const grace = req.body.graceHours ?? 24;
    const r = await rotateKey(req.params.id, req.user!.id, grace);
    await writeAudit({
      actor: userActor(req),
      action: 'ai_key.rotated',
      targetType: 'api_key',
      targetId: r.record.id,
      details: { previousId: r.previous.id, previousPrefix: r.previous.prefix, newPrefix: r.record.prefix, graceHours: grace },
      req,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({
      success: true,
      message:
        grace === 0
          ? 'New key issued and the old key revoked. Copy the new key now; it will not be shown again.'
          : `New key issued. The old key keeps working until ${r.previous.expiresAt}. Copy the new key now; it will not be shown again.`,
      data: { key: r.key, apiKey: r.record, previous: r.previous },
    });
  }),
);

export default router;
