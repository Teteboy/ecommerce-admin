/**
 * Customer routes (manager+).
 * - Order count / total spent / last order are computed from orders (DB-03), with money
 *   figures limited to the store currency and to revenue orders (see analyticsService).
 * - Deleting a customer with orders anonymises the record instead (decision D6, BUG-11).
 */
import express, { Response } from 'express';
import { body, param, query as q } from 'express-validator';
import { withTransaction } from '../config/database';
import { AuthRequest, requireManager } from '../middleware/auth';
import { AppError, asyncHandler, sendError, validate } from '../lib/http';
import { userActor, writeAudit } from '../lib/audit';
import { assertCustomerExists, getCustomer, listCustomers } from '../services/customerService';
import { listOrders } from '../services/orderService';

const router = express.Router();
router.use(requireManager);

const normaliseEmail = (v: string) => v.trim().toLowerCase();

router.get(
  '/',
  q('page').optional().isInt({ min: 1, max: 100000 }).toInt(),
  q('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  q('search').optional().isString().isLength({ min: 1, max: 100 }),
  validate,
  asyncHandler(async (req, res) => {
    const qy = req.query as any;
    res.json({ success: true, data: await listCustomers({ page: qy.page || 1, limit: qy.limit || 20, search: qy.search }) });
  }),
);

router.get(
  '/:id',
  param('id').isUUID(),
  validate,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await getCustomer(req.params.id) });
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
    await assertCustomerExists(req.params.id);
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
