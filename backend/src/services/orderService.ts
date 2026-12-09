/**
 * Order business logic (BUG-08, BUG-22, decisions D3/D4).
 *
 * Behaviour changes compared with the original code (documented in CHANGELOG.md):
 *  - Manual orders are created as status `pending`, payment `pending` (were forced to `confirmed`/`paid`).
 *  - Creating an order reserves stock immediately; cancelling an order that has not shipped returns it.
 *  - Tax rate and currency come from settings (were 19 % and EUR, hard-coded).
 *  - Stage 7: amounts are computed in the currency's minor units (no fractional francs) and the
 *    tax mode (none / exclusive / inclusive) and rate are recorded on the order.
 *  - Money is calculated in integer minor units (cents) and stored as DECIMAL.
 *  - Everything happens in one transaction: no orphan customers, no orders without items.
 *  - Status changes follow a state machine and are recorded in `order_status_history`.
 *  - Customer totals are no longer stored redundantly; they are computed from orders (DB-03).
 */
import crypto from 'crypto';
import { query, Queryable, withTransaction } from '../config/database';
import { AppError } from '../lib/http';
import { applyStockChange, StockChangeResult } from './inventoryService';
import { getBusinessSettings, TaxMode } from './settingsService';
import { fromMinor, toMinor } from '../lib/currency';

export const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'] as const;
export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'partially_refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Allowed status transitions. */
export const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'processing', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: ['refunded'],
  cancelled: [],
  refunded: [],
};

/** Statuses from which a cancellation returns the reserved stock (goods have not left the warehouse). */
const RESTOCK_ON_CANCEL_FROM: OrderStatus[] = ['pending', 'confirmed', 'processing'];


export const ORDER_SORTABLE = { created_at: 'o.created_at', total: 'o.total', order_number: 'o.order_number' } as const;

export interface OrderListFilters {
  page: number;
  limit: number;
  status?: OrderStatus;
  paymentStatus?: PaymentStatus;
  search?: string;
  orderNumber?: string;
  customerId?: string;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: keyof typeof ORDER_SORTABLE;
  sortOrder?: 'asc' | 'desc';
}

/** `dateTo` is inclusive of the whole day when given as YYYY-MM-DD (half-open range internally). */
export function dateRangeClause(column: string, params: unknown[], from?: string, to?: string): string[] {
  const out: string[] = [];
  if (from) out.push(`${column} >= $${params.push(from)}::timestamptz`);
  if (to) {
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(to);
    out.push(isDateOnly ? `${column} < ($${params.push(to)}::date + 1)` : `${column} <= $${params.push(to)}::timestamptz`);
  }
  return out;
}

export async function listOrders(f: OrderListFilters) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (f.status) where.push(`o.status = $${params.push(f.status)}`);
  if (f.paymentStatus) where.push(`o.payment_status = $${params.push(f.paymentStatus)}`);
  if (f.orderNumber) where.push(`o.order_number = $${params.push(f.orderNumber)}`);
  if (f.customerId) where.push(`o.customer_id = $${params.push(f.customerId)}`);
  if (f.search) {
    const i = params.push(`%${f.search}%`);
    where.push(`(o.order_number ILIKE $${i} OR c.email ILIKE $${i} OR c.first_name ILIKE $${i} OR c.last_name ILIKE $${i})`);
  }
  where.push(...dateRangeClause('o.created_at', params, f.dateFrom, f.dateTo));
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const orderBy = ORDER_SORTABLE[f.sortBy ?? 'created_at'] ?? ORDER_SORTABLE.created_at;
  const direction = f.sortOrder === 'asc' ? 'ASC' : 'DESC';

  const total = (await query(`SELECT COUNT(*)::int AS n FROM orders o LEFT JOIN customers c ON c.id = o.customer_id ${whereSql}`, params)).rows[0].n;
  const rows = (
    await query(
      `SELECT o.id, o.order_number, o.status, o.payment_status, o.fulfillment_status, o.subtotal, o.tax_amount,
              o.shipping_amount, o.discount_amount, o.total, o.currency, o.created_at, o.updated_at,
              CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object('id', c.id, 'email', c.email, 'firstName', c.first_name, 'lastName', c.last_name) END AS customer,
              (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id = o.id) AS item_count
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
       ${whereSql}
       ORDER BY ${orderBy} ${direction}, o.id
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, f.limit, (f.page - 1) * f.limit],
    )
  ).rows;
  return { orders: rows, pagination: { page: f.page, limit: f.limit, total, pages: Math.ceil(total / f.limit) } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getOrder(idOrNumber: string, db: Queryable = { query }) {
  const byId = UUID.test(idOrNumber);
  const res = await db.query(
    `SELECT o.id, o.order_number, o.status, o.payment_status, o.fulfillment_status, o.subtotal, o.tax_amount,
            o.shipping_amount, o.discount_amount, o.total, o.currency, o.notes, o.tags, o.created_at, o.updated_at,
            o.tax_rate, o.tax_inclusive,
            CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object('id', c.id, 'email', c.email, 'firstName', c.first_name,
              'lastName', c.last_name, 'phone', c.phone, 'company', c.company) END AS customer,
            CASE WHEN ba.id IS NULL THEN NULL ELSE json_build_object('firstName', ba.first_name, 'lastName', ba.last_name, 'company', ba.company,
              'addressLine1', ba.address_line_1, 'addressLine2', ba.address_line_2, 'city', ba.city, 'state', ba.state,
              'postalCode', ba.postal_code, 'country', ba.country, 'phone', ba.phone) END AS billing_address,
            CASE WHEN sa.id IS NULL THEN NULL ELSE json_build_object('firstName', sa.first_name, 'lastName', sa.last_name, 'company', sa.company,
              'addressLine1', sa.address_line_1, 'addressLine2', sa.address_line_2, 'city', sa.city, 'state', sa.state,
              'postalCode', sa.postal_code, 'country', sa.country, 'phone', sa.phone) END AS shipping_address,
            COALESCE((SELECT json_agg(json_build_object('id', oi.id, 'productId', oi.product_id, 'variantId', oi.variant_id,
                'productName', oi.product_name, 'variantName', oi.variant_name, 'sku', oi.sku, 'quantity', oi.quantity,
                'price', oi.price, 'total', oi.total) ORDER BY oi.created_at, oi.id)
              FROM order_items oi WHERE oi.order_id = o.id), '[]'::json) AS items,
            COALESCE((SELECT json_agg(json_build_object('fromStatus', h.from_status, 'toStatus', h.to_status,
                'fromPaymentStatus', h.from_payment_status, 'toPaymentStatus', h.to_payment_status, 'note', h.note, 'at', h.created_at)
                ORDER BY h.created_at)
              FROM order_status_history h WHERE h.order_id = o.id), '[]'::json) AS status_history
     FROM orders o
     LEFT JOIN customers c ON c.id = o.customer_id
     LEFT JOIN customer_addresses ba ON ba.id = o.billing_address_id
     LEFT JOIN customer_addresses sa ON sa.id = o.shipping_address_id
     WHERE ${byId ? 'o.id = $1' : 'o.order_number = $1'}`,
    [idOrNumber],
  );
  if (!res.rowCount) throw new AppError('NOT_FOUND', 'Order not found');
  return res.rows[0];
}

export interface CreateOrderInput {
  customerId?: string;
  customerEmail?: string;
  customerFirstName?: string;
  customerLastName?: string;
  items: { productId: string; quantity: number }[];
  notes?: string;
}

export interface CreateOrderResult {
  orderId: string;
  orderNumber: string;
  total: string;
  currency: string;
  stock: StockChangeResult[];
}

/**
 * Tax on a subtotal in minor units.
 *  - none:      no tax; total = subtotal
 *  - exclusive: prices exclude tax; tax = subtotal × rate, added to the total
 *  - inclusive: prices already include tax; the tax part is subtotal − subtotal ÷ (1 + rate); total = subtotal
 * Rounded once, on the order total, to whole minor units.
 */
export function computeTax(subtotal: number, mode: TaxMode, ratePercent: number): { tax: number; total: number } {
  if (mode === 'none' || ratePercent <= 0) return { tax: 0, total: subtotal };
  if (mode === 'exclusive') {
    const tax = Math.round((subtotal * ratePercent) / 100);
    return { tax, total: subtotal + tax };
  }
  const net = Math.round(subtotal / (1 + ratePercent / 100));
  return { tax: subtotal - net, total: subtotal };
}

function newOrderNumber(): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `ORD-${ymd}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export async function createOrder(input: CreateOrderInput, userId: string | null): Promise<CreateOrderResult> {
  // Merge duplicate lines so stock is checked against the real total quantity.
  const lines = new Map<string, number>();
  for (const it of input.items) lines.set(it.productId, (lines.get(it.productId) ?? 0) + it.quantity);

  return withTransaction(async (db) => {
    const { currency, taxMode, taxRatePercent } = await getBusinessSettings(db);

    let customerId: string | null = input.customerId ?? null;
    if (customerId) {
      const c = await db.query('SELECT id FROM customers WHERE id = $1 AND anonymized_at IS NULL', [customerId]);
      if (!c.rowCount) throw new AppError('NOT_FOUND', 'Customer not found');
    } else if (input.customerEmail) {
      const email = input.customerEmail.trim().toLowerCase();
      const c = await db.query(
        `INSERT INTO customers (email, first_name, last_name) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
         RETURNING id`,
        [email, input.customerFirstName ?? null, input.customerLastName ?? null],
      );
      customerId = c.rows[0].id;
    }

    // Lock products in a stable order to avoid deadlocks between concurrent orders.
    const productIds = Array.from(lines.keys()).sort();
    const products = await db.query(
      'SELECT id, name, sku, price, is_active, archived_at FROM products WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
      [productIds],
    );
    const byId = new Map(products.rows.map((p: any) => [p.id, p]));

    // All arithmetic in integer minor units of the store currency (francs for XAF, cents for EUR).
    let subtotal = 0;
    const items = productIds.map((pid) => {
      const p: any = byId.get(pid);
      if (!p || !p.is_active || p.archived_at) throw new AppError('VALIDATION_FAILED', `Product ${pid} not found or inactive`, { productId: pid });
      const qty = lines.get(pid)!;
      const unit = toMinor(p.price, currency);
      const line = unit * qty;
      subtotal += line;
      return { productId: pid, name: p.name, sku: p.sku, quantity: qty, unit, line };
    });

    const { tax, total } = computeTax(subtotal, taxMode, taxRatePercent);
    const orderNumber = newOrderNumber();

    const order = await db.query(
      `INSERT INTO orders (order_number, customer_id, status, payment_status, subtotal, tax_amount, total, currency, notes, tax_rate, tax_inclusive)
       VALUES ($1, $2, 'pending', 'pending', $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [
        orderNumber, customerId, fromMinor(subtotal, currency), fromMinor(tax, currency), fromMinor(total, currency), currency, input.notes ?? null,
        taxMode === 'none' ? 0 : taxRatePercent, taxMode === 'inclusive',
      ],
    );
    const orderId: string = order.rows[0].id;

    const stock: StockChangeResult[] = [];
    for (const it of items) {
      await db.query(
        `INSERT INTO order_items (order_id, product_id, product_name, sku, quantity, price, total) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [orderId, it.productId, it.name, it.sku, it.quantity, fromMinor(it.unit, currency), fromMinor(it.line, currency)],
      );
      stock.push(
        await applyStockChange(db, {
          productId: it.productId,
          delta: -it.quantity,
          type: 'stock_out',
          reason: `Order ${orderNumber}`,
          userId,
          referenceId: orderId,
          referenceType: 'order',
        }),
      );
    }

    await db.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, from_payment_status, to_payment_status, changed_by, note)
       VALUES ($1, NULL, 'pending', NULL, 'pending', $2, 'Order created')`,
      [orderId, userId],
    );

    return { orderId, orderNumber, total: fromMinor(total, currency), currency, stock };
  });
}

export interface StatusChangeInput {
  status?: OrderStatus;
  paymentStatus?: PaymentStatus;
  notes?: string;
  /** Optimistic concurrency: reject when the order is no longer in this status. */
  expectedCurrentStatus?: OrderStatus;
}

export interface StatusChangeResult {
  orderId: string;
  orderNumber: string;
  fromStatus: OrderStatus;
  toStatus: OrderStatus;
  fromPaymentStatus: PaymentStatus;
  toPaymentStatus: PaymentStatus;
  restocked: StockChangeResult[];
}

export async function changeOrderStatus(id: string, input: StatusChangeInput, userId: string | null): Promise<StatusChangeResult> {
  return withTransaction(async (db) => {
    const res = await db.query('SELECT id, order_number, status, payment_status, customer_id, total FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (!res.rowCount) throw new AppError('NOT_FOUND', 'Order not found');
    const o = res.rows[0];
    const from: OrderStatus = o.status;
    const to: OrderStatus = input.status ?? from;
    const fromPay: PaymentStatus = o.payment_status;
    const toPay: PaymentStatus = input.paymentStatus ?? fromPay;

    if (input.expectedCurrentStatus && input.expectedCurrentStatus !== from) {
      throw new AppError('CONFLICT', `Order is now "${from}", not "${input.expectedCurrentStatus}".`, { currentStatus: from });
    }
    if (to !== from && !TRANSITIONS[from].includes(to)) {
      throw new AppError('INVALID_TRANSITION', `An order cannot move from "${from}" to "${to}".`, { from, to, allowed: TRANSITIONS[from] });
    }

    const restocked: StockChangeResult[] = [];
    if (to === 'cancelled' && from !== 'cancelled' && RESTOCK_ON_CANCEL_FROM.includes(from)) {
      const items = await db.query(
        'SELECT product_id, quantity FROM order_items WHERE order_id = $1 AND product_id IS NOT NULL ORDER BY product_id',
        [id],
      );
      // Only return what this order actually took (orders created before Stage 2 never reserved stock).
      const reserved = await db.query(
        `SELECT product_id, -SUM(quantity)::int AS qty FROM inventory_transactions
         WHERE reference_type = 'order' AND reference_id = $1 GROUP BY product_id HAVING SUM(quantity) < 0`,
        [id],
      );
      const reservedMap = new Map(reserved.rows.map((r: any) => [r.product_id, r.qty]));
      for (const it of items.rows) {
        const qty = Math.min(it.quantity, (reservedMap.get(it.product_id) as number) ?? 0);
        if (qty > 0) {
          restocked.push(
            await applyStockChange(db, {
              productId: it.product_id,
              delta: qty,
              type: 'return',
              reason: `Order ${o.order_number} cancelled`,
              userId,
              referenceId: id,
              referenceType: 'order',
            }),
          );
          reservedMap.set(it.product_id, ((reservedMap.get(it.product_id) as number) ?? 0) - qty);
        }
      }
    }

    await db.query(
      `UPDATE orders SET status = $1, payment_status = $2, notes = COALESCE($3, notes) WHERE id = $4`,
      [to, toPay, input.notes ?? null, id],
    );
    await db.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, from_payment_status, to_payment_status, changed_by, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, from, to, fromPay, toPay, userId, input.notes ?? null],
    );
    return { orderId: id, orderNumber: o.order_number, fromStatus: from, toStatus: to, fromPaymentStatus: fromPay, toPaymentStatus: toPay, restocked };
  });
}
