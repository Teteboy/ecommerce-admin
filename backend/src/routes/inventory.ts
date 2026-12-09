/**
 * Inventory routes (manager+). Stock changes go through services/inventoryService.ts (BUG-10).
 */
import express, { Response } from 'express';
import { body, param, query as q } from 'express-validator';
import { query, withTransaction } from '../config/database';
import { AuthRequest, requireManager } from '../middleware/auth';
import { asyncHandler, sendError, validate } from '../lib/http';
import { userActor, writeAudit } from '../lib/audit';
import { applyStockChange, getInventoryItem, listInventory, stockHistory } from '../services/inventoryService';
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
    const qy = req.query as any;
    const data = await listInventory({ page: qy.page || 1, limit: qy.limit || 50, search: qy.search, stockStatus: qy.stockStatus });
    res.json({ success: true, data: { stats: await inventorySnapshot(), ...data } });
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
    res.json({ success: true, data: await stockHistory(req.query.productId as string | undefined, (req.query.limit as unknown as number) || 50) });
  }),
);

/** Inventory item detail (used by the AI API from Stage 3 as well). */
router.get(
  '/:productId',
  param('productId').isUUID(),
  validate,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await getInventoryItem(req.params.productId) });
  }),
);

export default router;
