/**
 * Product routes (staff only — mounted behind authenticateToken in app.ts, SEC-01/SEC-11).
 * Business rules live in services/productService.ts.
 */
import express, { Response } from 'express';
import { body, param, query as q } from 'express-validator';
import { query } from '../config/database';
import { AuthRequest, requireManager } from '../middleware/auth';
import { asyncHandler, sendError, validate } from '../lib/http';
import { userActor, writeAudit } from '../lib/audit';
import { imageUpload, removeStoredFile, storeImages, STORED_NAME } from '../lib/uploads';
import { addProductImages, createProduct, deleteProduct, getProduct, listProducts, SORTABLE, updateProduct } from '../services/productService';
import { emitToStaff, EVENTS } from '../realtime';
import logger from '../lib/logger';

const router = express.Router();

router.get(
  '/categories/all',
  asyncHandler(async (_req, res) => {
    const result = await query('SELECT id, name, slug, description, parent_id FROM categories WHERE is_active = true ORDER BY sort_order, name');
    res.json({ success: true, data: result.rows });
  }),
);

router.get(
  '/',
  q('page').optional().isInt({ min: 1, max: 100000 }).toInt(),
  q('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  q('category').optional().isUUID(),
  q('search').optional().isString().isLength({ min: 1, max: 100 }),
  q('sku').optional().isString().isLength({ min: 1, max: 100 }),
  q('status').optional().isIn(['active', 'inactive']),
  q('includeArchived').optional().isBoolean().toBoolean(),
  q('minPrice').optional().isFloat({ min: 0 }).toFloat(),
  q('maxPrice').optional().isFloat({ min: 0 }).toFloat(),
  q('stockBelow').optional().isInt({ min: 0 }).toInt(),
  q('sortBy').optional().isIn(Object.keys(SORTABLE)),
  q('sortOrder').optional().isIn(['asc', 'desc']),
  validate,
  asyncHandler(async (req, res) => {
    const qy = req.query as any;
    const data = await listProducts({ ...qy, page: qy.page || 1, limit: qy.limit || 20 });
    res.json({ success: true, data });
  }),
);

router.get(
  '/:id',
  param('id').isUUID(),
  validate,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await getProduct(req.params.id) });
  }),
);

const productBody = (optional: boolean) => {
  const f = (name: string) => (optional ? body(name).optional() : body(name));
  return [
    f('name').isString().trim().isLength({ min: 1, max: 255 }),
    f('sku').isString().trim().isLength({ min: 1, max: 100 }),
    f('price').isFloat({ min: 0, max: 99_999_999 }).toFloat(),
    body('comparePrice').optional({ values: 'null' }).isFloat({ min: 0, max: 99_999_999 }).toFloat(),
    body('costPrice').optional({ values: 'null' }).isFloat({ min: 0, max: 99_999_999 }).toFloat(),
    body('description').optional({ values: 'null' }).isString().isLength({ max: 20000 }),
    body('shortDescription').optional({ values: 'null' }).isString().isLength({ max: 500 }),
    body('categoryIds').optional().isArray({ max: 50 }),
    body('categoryIds.*').isUUID(),
    body('stockQuantity').optional().isInt({ min: 0, max: 1_000_000_000 }).toInt(),
    body('lowStockThreshold').optional().isInt({ min: 0, max: 1_000_000_000 }).toInt(),
    body('isActive').optional().isBoolean().toBoolean(),
    body('isFeatured').optional().isBoolean().toBoolean(),
    body('weight').optional({ values: 'null' }).isFloat({ min: 0, max: 99999 }).toFloat(),
    body('dimensions').optional({ values: 'null' }).isObject(),
    body('seoTitle').optional({ values: 'null' }).isString().isLength({ max: 255 }),
    body('seoDescription').optional({ values: 'null' }).isString().isLength({ max: 500 }),
    body('tags').optional().isArray({ max: 50 }),
    body('tags.*').isString().trim().isLength({ min: 1, max: 50 }),
  ];
};

router.post(
  '/',
  requireManager,
  ...productBody(false),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const product = await createProduct(req.body, req.user!.id);
    await writeAudit({ actor: userActor(req), action: 'product.created', targetType: 'product', targetId: product.id, details: { sku: product.sku }, req });
    emitToStaff(EVENTS.productCreated, { productId: product.id });
    res.status(201).json({ success: true, message: 'Product created successfully', data: product });
  }),
);

const updateHandler = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { product, stock } = await updateProduct(req.params.id, req.body, req.user!.id);
  await writeAudit({
    actor: userActor(req),
    action: 'product.updated',
    targetType: 'product',
    targetId: product.id,
    details: { fields: Object.keys(req.body).slice(0, 30), ...(stock ? { stockChange: stock.adjustment } : {}) },
    req,
  });
  emitToStaff(EVENTS.productUpdated, { productId: product.id });
  if (stock?.lowStock && stock.adjustment < 0) emitToStaff(EVENTS.stockLow, { productId: product.id, stockQuantity: stock.newStock });
  res.json({ success: true, message: 'Product updated successfully', data: product });
});

router.put('/:id', requireManager, param('id').isUUID(), ...productBody(true), validate, updateHandler);
router.patch('/:id', requireManager, param('id').isUUID(), ...productBody(true), validate, updateHandler);

router.delete(
  '/:id',
  requireManager,
  param('id').isUUID(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const result = await deleteProduct(req.params.id);
    for (const f of result.imageFiles) {
      if (!STORED_NAME.test(f)) continue;
      try {
        removeStoredFile(f);
      } catch {
        logger.warn({ file: f }, 'Could not remove product image file');
      }
    }
    await writeAudit({
      actor: userActor(req),
      action: result.archived ? 'product.archived' : 'product.deleted',
      targetType: 'product',
      targetId: req.params.id,
      details: { name: result.name },
      req,
    });
    emitToStaff(EVENTS.productDeleted, { productId: req.params.id, archived: result.archived });
    res.json({
      success: true,
      message: result.archived
        ? 'The product appears in existing orders, so it was archived (hidden and inactive) instead of deleted.'
        : 'Product deleted successfully',
      data: { archived: result.archived },
    });
  }),
);

router.post(
  '/:id/images',
  requireManager,
  param('id').isUUID(),
  validate,
  imageUpload.array('images', 10),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (!files.length) return sendError(res, 'VALIDATION_FAILED', 'No images uploaded');
    await getProduct(req.params.id); // 404 before anything is written to disk
    const stored = storeImages(files);
    try {
      const images = await addProductImages(
        req.params.id,
        stored.map((s) => ({ url: s.url, altText: '' })),
      );
      emitToStaff(EVENTS.productUpdated, { productId: req.params.id });
      res.status(201).json({ success: true, message: `${images.length} image(s) uploaded successfully`, data: images });
    } catch (err) {
      stored.forEach((s) => removeStoredFile(s.filename));
      throw err;
    }
  }),
);

export default router;
