/**
 * /api/v1/ai — the AI integration API. Built from ai/operations.ts.
 * Order of checks for every request: API key → per-key rate limit → scope → idempotency → validation → handler.
 */
import express from 'express';
import { asyncHandler, validate } from '../../lib/http';
import { aiRateLimit, authenticateApiKey, requireScope } from '../../middleware/apiKeyAuth';
import { idempotency } from '../../middleware/idempotency';
import { OPERATIONS, ok } from '../../ai/operations';
import { buildOpenApi } from '../../ai/openapi';

const router = express.Router();

router.use(authenticateApiKey, aiRateLimit);

router.get('/openapi.json', (_req, res) => {
  res.json(buildOpenApi());
});

for (const op of OPERATIONS) {
  const chain = [
    ...(op.scope ? [requireScope(op.scope)] : []),
    ...(op.idempotency !== 'none' ? [idempotency(op.idempotency)] : []),
    ...op.validators,
    validate,
    asyncHandler(async (req, res) => {
      await op.handler(req, res);
    }),
  ];
  router[op.method](op.path, ...chain);
}

router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `No AI API operation for ${req.method} ${req.path}. See GET /api/v1/ai/capabilities.`,
    error: { code: 'NOT_FOUND', message: `No AI API operation for ${req.method} ${req.path}. See GET /api/v1/ai/capabilities.` },
    meta: { requestId: res.locals.requestId },
  });
});

export { ok };
export default router;
