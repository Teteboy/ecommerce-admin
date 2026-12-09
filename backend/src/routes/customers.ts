/**
 * Customer routes (manager+).
 * - Order count / total spent / last order are computed from orders (DB-03), with money
 *   figures limited to the store currency and to revenue orders (see analyticsService).
 * - Deleting a customer with orders anonymises the record instead (decision D6, BUG-11).
 */
import express, { Response } from 'express';
import { body, param, query as q } from 'express-validator';
import { query, withTransaction } from '../config/database';
import { AuthRequest, requireManager } from '../middleware/auth';
import { AppError, asyncHandler, sendError, validate } from '../lib/http';
import { userActor, writeAudit } from '../lib/audit';
import { REVENUE_ORDER } from '../services/analyticsService';
import { getBusinessSettings } from '../services/settingsService';
import { listOrders } from '../services/orderService';

const router = express.Router();
router.use(requireManager);

const STATS = (currencyParam: string) => `
  (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled') AS total_orders,
  (SELECT COALESCE(SUM(o.total), 0) FROM orders o WHERE o.customer_id = c.id AND o.currency = ${currencyParam} AND ${REVENUE_ORDER}) AS total_spent,
  (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id) AS last_order_date`;

const normaliseEmail = (v: string) => v.trim().toLowerCase();

router.get(
  '/',
  q('page').optional().isInt({ min: 1, max: 100000 }).toInt(),
  q('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  q('search').optional().isString().isLength({ min: 1, max: 100 }),
  validate,
  asyncHandler(async (req, res) => {
    const page = (req.query.page as unknown as number) || 1;
    const limit = (req.query.limit as unknown as number) || 20;
    const { currency } = await getBusinessSettings();
    // $1 is always the currency (used by the STATS sub-queries); filters start at $2.
    const params: unknown[] = [currency];
    const where = ['c.anonymized_at IS NULL'];
    if (req.query.search) {
      const i = params.push(`%${req.query.search}%`);
      where.push(`(c.email ILIKE $${i} OR c.first_name ILIKE $${i} OR c.last_name ILIKE $${i} OR c.company ILIKE $${i})`);
    }
    const whereSql = `WHERE ${where.join(' AND ')}`;
    // The count does not need the currency: renumber the filter parameters from $1.
    const countSql = whereSql.replace(/\$(\d+)/g, (_m, n) => `$${Number(n) - 1}`);
    const total = (await query(`SELECT COUNT(*)::int AS n FROM customers c ${countSql}`, params.slice(1))).rows[0].n;
    const rows = (
      await query(
        `SELECT c.id, c.email, c.first_name, c.last_name, c.phone, c.company, c.accepts_marketing, c.created_at, c.updated_at, ${STATS('$1')}
         FROM customers c ${whereSql} ORDER BY c.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, (page - 1) * limit],
      )
    ).rows;
    const stats = (
      await query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE created_at >= CURRENT_TIMESTAMP - INTERVAL '30 days')::int AS new_last_30_days,
                COUNT(*) FILTER (WHERE accepts_marketing)::int AS accepts_marketing
         FROM customers WHERE anonymized_at IS NULL`,
      )
    ).rows[0];
    res.json({ success: true, data: { customers: rows, currency, stats, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
  }),
);

router.get(
  '/:id',
  param('id').isUUID(),
  validate,
  asyncHandler(async (req, res) => {
    const { currency } = await getBusinessSettings();
    const r = await query(
      `SELECT c.id, c.email, c.first_name, c.last_name, c.phone, c.company, c.accepts_marketing, c.tax_exempt,
              c.created_at, c.updated_at, ${STATS('$2')},
              COALESCE((SELECT json_agg(json_build_object('id', ca.id, 'type', ca.type, 'firstName', ca.first_name, 'lastName', ca.last_name,
                 'company', ca.company, 'addressLine1', ca.address_line_1, 'addressLine2', ca.address_line_2, 'city', ca.city,
                 'state', ca.state, 'postalCode', ca.postal_code, 'country', ca.country, 'phone', ca.phone, 'isDefault', ca.is_default))
                FROM customer_addresses ca WHERE ca.customer_id = c.id), '[]'::json) AS addresses
       FROM customers c WHERE c.id = $1 AND c.anonymized_at IS NULL`,
      [req.params.id, currency],
    );
    if (!r.rowCount) return sendError(res, 'NOT_FOUND', 'Customer not found');
    res.json({ success: true, data: { ...r.rows[0], currency } });
  }),
);

/** Purchase history. */
router.get(
  '/:id/orders',
  param('id').isUUID(),
  q('page').optional().isInt({ min: 1 }).toInt(),
  q('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  validate,
  asyncHandler(async (req, res) => {
    const exists = await query('SELECT 1 FROM customers WHERE id = $1', [req.params.id]);
    if (!exists.rowCount) return sendError(res, 'NOT_FOUND', 'Customer not found');
    const qy = req.query as any;
    res.json({ success: true, data: await listOrders({ customerId: req.params.id, page: qy.page || 1, limit: qy.limit || 20 }) });
  }),
);

const customerBody = (optional: boolean) => [
  optional ? body('email').optional().isEmail().isLength({ max: 255 }) : body('email').isEmail().isLength({ max: 255 }),
  body('firstName').optional({ values: 'null' }).isString().trim().isLength({ max: 100 }),
  body('lastName').optional({ values: 'null' }).isString().trim().isLength({ max: 100 }),
  body('phone').optional({ values: 'null' }).isString().trim().isLength({ max: 50 }),
  body('company').optional({ values: 'null' }).isString().trim().isLength({ max: 255 }),
  body('acceptsMarketing').optional().isBoolean().toBoolean(),
];

router.post(
  '/',
  ...customerBody(false),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const email = normaliseEmail(req.body.email);
    const { firstName, lastName, phone, company, acceptsMarketing } = req.body;
    const created = await withTransaction(async (db) => {
      const exists = await db.query('SELECT 1 FROM customers WHERE email = $1', [email]);
      if (exists.rowCount) throw new AppError('CONFLICT', 'Email already exists');
      const r = await db.query(
        `INSERT INTO customers (email, first_name, last_name, phone, company, accepts_marketing) VALUES ($1, $2, $3, $4, $5, COALESCE($6, false))
         RETURNING id, email, first_name, last_name, phone, company, accepts_marketing, created_at`,
        [email, firstName ?? null, lastName ?? null, phone ?? null, company ?? null, acceptsMarketing ?? null],
      );
      await writeAudit({ actor: userActor(req), action: 'customer.created', targetType: 'customer', targetId: r.rows[0].id, req }, db);
      return r.rows[0];
    });
    res.status(201).json({ success: true, message: 'Customer created successfully', data: created });
  }),
);

const updateCustomer = asyncHandler(async (req: AuthRequest, res: Response) => {
  const id = req.params.id;
  const email = req.body.email !== undefined ? normaliseEmail(req.body.email) : undefined;
  const fields: Record<string, unknown> = {
    email,
    first_name: req.body.firstName,
    last_name: req.body.lastName,
    phone: req.body.phone,
    company: req.body.company,
    accepts_marketing: req.body.acceptsMarketing,
  };
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
  if (!entries.length) return sendError(res, 'VALIDATION_FAILED', 'No valid fields to update');

  await withTransaction(async (db) => {
    const exists = await db.query('SELECT 1 FROM customers WHERE id = $1 AND anonymized_at IS NULL FOR UPDATE', [id]);
    if (!exists.rowCount) throw new AppError('NOT_FOUND', 'Customer not found');
    if (email) {
      const taken = await db.query('SELECT 1 FROM customers WHERE email = $1 AND id <> $2', [email, id]);
      if (taken.rowCount) throw new AppError('CONFLICT', 'Email is already in use');
    }
    const params: unknown[] = [];
    // Column names come from the fixed `fields` map above, never from the request.
    const sets = entries.map(([col, v]) => `${col} = $${params.push(v)}`);
    await db.query(`UPDATE customers SET ${sets.join(', ')} WHERE id = $${params.push(id)}`, params);
    await writeAudit(
      { actor: userActor(req), action: 'customer.updated', targetType: 'customer', targetId: id, details: { fields: entries.map(([c]) => c) }, req },
      db,
    );
  });
  res.json({ success: true, message: 'Customer updated successfully' });
});

router.put('/:id', param('id').isUUID(), ...customerBody(true), validate, updateCustomer);
router.patch('/:id', param('id').isUUID(), ...customerBody(true), validate, updateCustomer);

router.delete(
  '/:id',
  param('id').isUUID(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const id = req.params.id;
    const anonymised = await withTransaction(async (db) => {
      const c = await db.query('SELECT id FROM customers WHERE id = $1 AND anonymized_at IS NULL FOR UPDATE', [id]);
      if (!c.rowCount) throw new AppError('NOT_FOUND', 'Customer not found');
      const hasOrders = (await db.query('SELECT 1 FROM orders WHERE customer_id = $1 LIMIT 1', [id])).rowCount;
      if (hasOrders) {
        // Keep orders (accounting) but remove personal data from the customer and their addresses.
        await db.query(
          `UPDATE customers SET email = 'anonymised+' || id || '@invalid', first_name = NULL, last_name = NULL, phone = NULL,
             company = NULL, accepts_marketing = false, anonymized_at = CURRENT_TIMESTAMP WHERE id = $1`,
          [id],
        );
        await db.query(
          `UPDATE customer_addresses SET first_name = '-', last_name = '-', company = NULL, address_line_1 = '-', address_line_2 = NULL,
             phone = NULL WHERE customer_id = $1`,
          [id],
        );
      } else {
        await db.query('DELETE FROM customers WHERE id = $1', [id]);
      }
      await writeAudit(
        { actor: userActor(req), action: hasOrders ? 'customer.anonymised' : 'customer.deleted', targetType: 'customer', targetId: id, req },
        db,
      );
      return !!hasOrders;
    });
    res.json({
      success: true,
      message: anonymised
        ? 'The customer has orders, so their personal data was anonymised and the orders were kept.'
        : 'Customer deleted successfully',
      data: { anonymised },
    });
  }),
);

export default router;
