/**
 * Order routes (staff only, SEC-01). Business rules: services/orderService.ts.
 * Payment status changes require admin+ (no AI or manager can mark an order paid).
 */
import express, { Response } from 'express';
import { body, param, query as q } from 'express-validator';
import { AuthRequest, requireManager } from '../middleware/auth';
import { asyncHandler, sendError, validate } from '../lib/http';
import { userActor, writeAudit } from '../lib/audit';
import * as analytics from '../services/analyticsService';
import { changeOrderStatus, createOrder, getOrder, listOrders, ORDER_SORTABLE, ORDER_STATUSES, PAYMENT_STATUSES } from '../services/orderService';
import { emitToStaff, EVENTS } from '../realtime';

const router = express.Router();
router.use(requireManager);

router.get(
  '/',
  q('page').optional().isInt({ min: 1, max: 100000 }).toInt(),
  q('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  q('status').optional().isIn(ORDER_STATUSES),
  q('paymentStatus').optional().isIn(PAYMENT_STATUSES),
  q('search').optional().isString().isLength({ min: 1, max: 100 }),
  q('orderNumber').optional().isString().isLength({ min: 1, max: 50 }),
  q('customerId').optional().isUUID(),
  q('dateFrom').optional().isISO8601(),
  q('dateTo').optional().isISO8601(),
  q('sortBy').optional().isIn(Object.keys(ORDER_SORTABLE)),
  q('sortOrder').optional().isIn(['asc', 'desc']),
  validate,
  asyncHandler(async (req, res) => {
    const qy = req.query as any;
    res.json({ success: true, data: await listOrders({ ...qy, page: qy.page || 1, limit: qy.limit || 20 }) });
  }),
);

/** Last-30-days order statistics (store currency). */
router.get(
  '/stats/overview',
  asyncHandler(async (_req, res) => {
    const s = await analytics.salesSummary(analytics.defaultPeriod(30));
    const status = await analytics.statusDistribution(analytics.defaultPeriod(30));
    res.json({
      success: true,
      data: {
        period: s.period,
        currency: s.currency,
        totalOrders: s.orders,
        pendingOrders: status.pending,
        completedOrders: status.delivered,
        paidOrders: s.revenueOrders,
        revenue: s.revenue,
        averageOrderValue: s.averageOrderValue,
      },
    });
  }),
);

router.get(
  '/:id',
  param('id').isString().isLength({ min: 1, max: 64 }),
  validate,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await getOrder(req.params.id) });
  }),
);

router.put(
  '/:id/status',
  param('id').isUUID(),
  body('status').optional().isIn(ORDER_STATUSES),
  body('paymentStatus').optional().isIn(PAYMENT_STATUSES),
  body('notes').optional().isString().isLength({ max: 1000 }),
  body('expectedCurrentStatus').optional().isIn(ORDER_STATUSES),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { status, paymentStatus, notes, expectedCurrentStatus } = req.body;
    if (status === undefined && paymentStatus === undefined && notes === undefined) {
      return sendError(res, 'VALIDATION_FAILED', 'Provide status, paymentStatus or notes.');
    }
    if (paymentStatus !== undefined && req.user!.role === 'manager') {
      return sendError(res, 'INSUFFICIENT_PERMISSION', 'Only administrators can change the payment status.');
    }
    const r = await changeOrderStatus(req.params.id, { status, paymentStatus, notes, expectedCurrentStatus }, req.user!.id);
    await writeAudit({
      actor: userActor(req),
      action: 'order.status.changed',
      targetType: 'order',
      targetId: r.orderId,
      details: { from: r.fromStatus, to: r.toStatus, fromPayment: r.fromPaymentStatus, toPayment: r.toPaymentStatus },
      req,
    });
    emitToStaff(EVENTS.orderUpdated, { orderId: r.orderId, orderNumber: r.orderNumber, status: r.toStatus, paymentStatus: r.toPaymentStatus });
    res.json({ success: true, message: 'Order status updated successfully', data: r });
  }),
);

router.post(
  '/',
  body('customerId').optional().isUUID(),
  body('customerEmail').optional().isEmail().isLength({ max: 255 }),
  body('customerFirstName').optional().isString().trim().isLength({ min: 1, max: 100 }),
  body('customerLastName').optional().isString().trim().isLength({ min: 1, max: 100 }),
  body('items').isArray({ min: 1, max: 200 }),
  body('items.*.productId').isUUID(),
  body('items.*.quantity').isInt({ min: 1, max: 100000 }).toInt(),
  body('notes').optional().isString().isLength({ max: 1000 }),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const result = await createOrder(req.body, req.user!.id);
    await writeAudit({
      actor: userActor(req),
      action: 'order.created',
      targetType: 'order',
      targetId: result.orderId,
      details: { orderNumber: result.orderNumber, total: result.total, currency: result.currency },
      req,
    });
    emitToStaff(EVENTS.orderCreated, { orderId: result.orderId, orderNumber: result.orderNumber });
    for (const s of result.stock) if (s.lowStock) emitToStaff(EVENTS.stockLow, { productId: s.productId, stockQuantity: s.newStock });
    res.status(201).json({
      success: true,
      message: 'Order created successfully',
      data: { orderId: result.orderId, orderNumber: result.orderNumber, total: result.total, currency: result.currency, status: 'pending', paymentStatus: 'pending' },
    });
  }),
);

export default router;
