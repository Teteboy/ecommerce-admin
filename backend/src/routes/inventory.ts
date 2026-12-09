/**
 * Inventory routes (manager+). Stock changes go through services/inventoryService.ts (BUG-10).
 */
import express, { Response } from 'express';
import { body, param, query as q } from 'express-validator';
import { query, withTransaction } from '../config/database';
import { AuthRequest, requireManager } from '../middleware/auth';
import { asyncHandler, sendError, validate } from '../lib/http';
import { userActor, writeAudit } from '../lib/audit';
import { applyStockChange } from '../services/inventoryService';
import { inventorySnapshot, lowStock } from '../services/analyticsService';
import { emitToStaff, EVENTS } from '../realtime';

const router = express.Router();
router.use(requireManager);

router.get(
  '/',
  q('page').optional().isInt({ min: 1, max: 100000 }).toInt(),
  q('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  q('search').optional().isString().isLength({ min: 1, max: 100 }),
  q('stockStatus').optional().isIn(['in_stock', 'low_stock', 'out_of_stock']),
  validate,
  asyncHandler(async (req, res) => {
    const page = (req.query.page as unknown as number) || 1;
    const limit = (req.query.limit as unknown as number) || 50;
    const params: unknown[] = [];
    const where = ['p.archived_at IS NULL'];
    if (req.query.search) {
      const i = params.push(`%${req.query.search}%`);
      where.push(`(p.name ILIKE $${i} OR p.sku ILIKE $${i})`);
    }
    const status = req.query.stockStatus;
    if (status === 'out_of_stock') where.push('p.stock_quantity = 0');
    if (status === 'low_stock') where.push('p.stock_quantity > 0 AND p.stock_quantity <= p.low_stock_threshold');
    if (status === 'in_stock') where.push('p.stock_quantity > p.low_stock_threshold');
    const whereSql = `WHERE ${where.join(' AND ')}`;

    const total = (await query(`SELECT COUNT(*)::int AS n FROM products p ${whereSql}`, params)).rows[0].n;
    const rows = (
      await query(
        `SELECT p.id, p.name, p.sku, p.price, p.cost_price, p.stock_quantity, p.low_stock_threshold, p.is_active, p.created_at, p.updated_at,
                (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order LIMIT 1) AS image,
                CASE WHEN p.stock_quantity = 0 THEN 'out_of_stock'
                     WHEN p.stock_quantity <= p.low_stock_threshold THEN 'low_stock' ELSE 'in_stock' END AS stock_status
         FROM products p ${whereSql} ORDER BY p.name
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, (page - 1) * limit],
      )
    ).rows;
    res.json({ success: true, data: { stats: await inventorySnapshot(), inventory: rows, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
  }),
);

router.get(
  '/alerts',
  q('threshold').optional().isInt({ min: 0, max: 1_000_000 }).toInt(),
  validate,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await lowStock(req.query.threshold as unknown as number | undefined) });
  }),
);

router.post(
  '/adjust',
  body('productId').isUUID(),
  body('type').isIn(['add', 'remove', 'set']),
  body('quantity').isInt({ min: 0, max: 1_000_000_000 }).toInt(),
  body('reason').optional().isString().trim().isLength({ max: 500 }),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { productId, type, quantity, reason } = req.body as { productId: string; type: 'add' | 'remove' | 'set'; quantity: number; reason?: string };
    if (type !== 'set' && quantity === 0) return sendError(res, 'VALIDATION_FAILED', 'Quantity must be greater than 0');
    const result = await withTransaction(async (db) => {
      const r = await applyStockChange(db, {
        productId,
        ...(type === 'set' ? { setTo: quantity } : { delta: type === 'add' ? quantity : -quantity }),
        reason: reason || 'Manual adjustment',
        userId: req.user!.id,
        referenceType: 'adjustment',
      });
      await writeAudit(
        { actor: userActor(req), action: 'inventory.adjusted', targetType: 'product', targetId: productId, details: { type, quantity, delta: r.adjustment }, req },
        db,
      );
      return r;
    });
    emitToStaff(EVENTS.productUpdated, { productId });
    if (result.lowStock && result.adjustment < 0) emitToStaff(EVENTS.stockLow, { productId, stockQuantity: result.newStock });
    res.json({
      success: true,
      message: 'Stock adjusted successfully',
      data: { previousStock: result.previousStock, newStock: result.newStock, adjustment: result.adjustment },
    });
  }),
);

router.post(
  '/reorder-point',
  body('productId').isUUID(),
  body('reorderPoint').isInt({ min: 0, max: 1_000_000_000 }).toInt(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const r = await query('UPDATE products SET low_stock_threshold = $1 WHERE id = $2 RETURNING id', [req.body.reorderPoint, req.body.productId]);
    if (!r.rowCount) return sendError(res, 'NOT_FOUND', 'Product not found');
    await writeAudit({ actor: userActor(req), action: 'inventory.reorder_point.set', targetType: 'product', targetId: req.body.productId, details: { reorderPoint: req.body.reorderPoint }, req });
    res.json({ success: true, message: 'Reorder point updated successfully' });
  }),
);

router.get(
  '/transactions',
  q('productId').optional().isUUID(),
  q('limit').optional().isInt({ min: 1, max: 500 }).toInt(),
  validate,
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    let where = '';
    if (req.query.productId) where = `WHERE it.product_id = $${params.push(req.query.productId)}`;
    const r = await query(
      `SELECT it.id, it.product_id, it.transaction_type, it.quantity, it.balance_after, it.ledger_version, it.reason,
              it.reference_id, it.reference_type, it.created_at,
              p.name AS product_name, p.sku AS product_sku,
              NULLIF(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), '') AS created_by_name
       FROM inventory_transactions it JOIN products p ON p.id = it.product_id LEFT JOIN users u ON u.id = it.created_by
       ${where} ORDER BY it.created_at DESC, it.id LIMIT $${params.push((req.query.limit as unknown as number) || 50)}`,
      params,
    );
    res.json({ success: true, data: r.rows });
  }),
);

/** Inventory item detail (used by the AI API from Stage 3 as well). */
router.get(
  '/:productId',
  param('productId').isUUID(),
  validate,
  asyncHandler(async (req, res) => {
    const r = await query(
      `SELECT id, name, sku, stock_quantity, low_stock_threshold, is_active, updated_at,
              CASE WHEN stock_quantity = 0 THEN 'out_of_stock' WHEN stock_quantity <= low_stock_threshold THEN 'low_stock' ELSE 'in_stock' END AS stock_status
       FROM products WHERE id = $1`,
      [req.params.productId],
    );
    if (!r.rowCount) return sendError(res, 'NOT_FOUND', 'Product not found');
    res.json({ success: true, data: r.rows[0] });
  }),
);

export default router;
