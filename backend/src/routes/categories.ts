/**
 * Category management (Stage 7). Managers and administrators (every dashboard role) read, create,
 * change and delete categories; the guard is explicit so a future lower role cannot. Changes are
 * audited.
 */
import express, { Response } from 'express';
import { body, param, query as q } from 'express-validator';
import { AuthRequest, requireManager } from '../middleware/auth';
import { asyncHandler, validate } from '../lib/http';
import { userActor, writeAudit } from '../lib/audit';
import { createCategory, deleteCategory, listCategories, updateCategory } from '../services/categoryService';

const router = express.Router();

const fields = (required: boolean) => [
  (required ? body('name') : body('name').optional()).isString().trim().isLength({ min: 1, max: 255 }).withMessage('Name: 1 to 255 characters'),
  body('description').optional({ values: 'null' }).isString().isLength({ max: 2000 }),
  body('parentId').optional({ values: 'null' }).isUUID().withMessage('parentId must be a category ID'),
  body('isActive').optional().isBoolean().toBoolean(),
  body('sortOrder').optional().isInt({ min: -100000, max: 100000 }).toInt(),
];

router.get(
  '/',
  q('includeInactive').optional().isBoolean().toBoolean(),
  validate,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await listCategories({ includeInactive: req.query.includeInactive as unknown as boolean }) });
  }),
);

router.post(
  '/',
  requireManager,
  ...fields(true),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const c = await createCategory(req.body);
    await writeAudit({ actor: userActor(req), action: 'category.created', targetType: 'category', targetId: c.id, details: { name: c.name }, req });
    res.status(201).json({ success: true, message: 'Category created', data: c });
  }),
);

router.put(
  '/:id',
  requireManager,
  param('id').isUUID(),
  ...fields(false),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const c = await updateCategory(req.params.id, req.body);
    await writeAudit({ actor: userActor(req), action: 'category.updated', targetType: 'category', targetId: c.id, details: { fields: Object.keys(req.body).slice(0, 10) }, req });
    res.json({ success: true, message: 'Category updated', data: c });
  }),
);

router.delete(
  '/:id',
  requireManager,
  param('id').isUUID(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const r = await deleteCategory(req.params.id);
    await writeAudit({ actor: userActor(req), action: 'category.deleted', targetType: 'category', targetId: req.params.id, details: { name: r.name }, req });
    res.json({ success: true, message: 'Category deleted' });
  }),
);

export default router;
