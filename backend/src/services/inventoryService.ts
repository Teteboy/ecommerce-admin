/**
 * Inventory rules (BUG-10). Every stock change goes through `applyStockChange`:
 *  - runs inside the caller's transaction and locks the product row (no lost updates);
 *  - never lets stock go below zero (the request is rejected, not clamped);
 *  - writes a ledger row with the signed change and the resulting balance.
 */
import { PoolClient } from 'pg';
import { query } from '../config/database';
import { AppError } from '../lib/http';

export type LedgerType = 'stock_in' | 'stock_out' | 'adjustment' | 'return' | 'damage';

export interface StockChange {
  productId: string;
  /** Signed change. Provide exactly one of `delta` and `setTo`. */
  delta?: number;
  setTo?: number;
  type?: LedgerType;
  reason: string;
  userId: string | null;
  referenceId?: string | null;
  referenceType?: 'order' | 'adjustment' | 'product_edit' | null;
}

export interface StockChangeResult {
  productId: string;
  previousStock: number;
  newStock: number;
  adjustment: number;
  lowStock: boolean;
  name: string;
  sku: string;
}

export async function applyStockChange(db: PoolClient, change: StockChange): Promise<StockChangeResult> {
  if ((change.delta === undefined) === (change.setTo === undefined)) {
    throw new AppError('VALIDATION_FAILED', 'Provide either an adjustment or a target quantity.');
  }
  const current = await db.query(
    'SELECT id, name, sku, stock_quantity, low_stock_threshold FROM products WHERE id = $1 FOR UPDATE',
    [change.productId],
  );
  if (!current.rowCount) throw new AppError('NOT_FOUND', 'Product not found');
  const row = current.rows[0];
  const previous: number = row.stock_quantity;
  const delta = change.setTo !== undefined ? change.setTo - previous : (change.delta as number);
  const next = previous + delta;

  if (!Number.isInteger(delta) || !Number.isSafeInteger(next)) throw new AppError('VALIDATION_FAILED', 'Quantity must be a whole number.');
  if (next < 0) {
    throw new AppError('INSUFFICIENT_STOCK', `Not enough stock for ${row.sku}: ${previous} available, ${-delta} requested.`, {
      productId: row.id,
      available: previous,
      requested: -delta,
    });
  }
  if (delta === 0) {
    return { productId: row.id, previousStock: previous, newStock: previous, adjustment: 0, lowStock: previous <= row.low_stock_threshold, name: row.name, sku: row.sku };
  }

  await db.query('UPDATE products SET stock_quantity = $1 WHERE id = $2', [next, row.id]);
  const type: LedgerType = change.type ?? (change.setTo !== undefined ? 'adjustment' : delta > 0 ? 'stock_in' : 'stock_out');
  await db.query(
    `INSERT INTO inventory_transactions
       (product_id, transaction_type, quantity, balance_after, reason, reference_id, reference_type, created_by, ledger_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 2)`,
    [row.id, type, delta, next, change.reason, change.referenceId ?? null, change.referenceType ?? null, change.userId],
  );
  return { productId: row.id, previousStock: previous, newStock: next, adjustment: delta, lowStock: next <= row.low_stock_threshold, name: row.name, sku: row.sku };
}

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

const STOCK_STATUS_SQL = `CASE WHEN p.stock_quantity = 0 THEN 'out_of_stock'
  WHEN p.stock_quantity <= p.low_stock_threshold THEN 'low_stock' ELSE 'in_stock' END`;

export async function listInventory(f: { page: number; limit: number; search?: string; stockStatus?: StockStatus }) {
  const params: unknown[] = [];
  const where = ['p.archived_at IS NULL'];
  if (f.search) {
    const i = params.push(`%${f.search}%`);
    where.push(`(p.name ILIKE $${i} OR p.sku ILIKE $${i})`);
  }
  if (f.stockStatus === 'out_of_stock') where.push('p.stock_quantity = 0');
  if (f.stockStatus === 'low_stock') where.push('p.stock_quantity > 0 AND p.stock_quantity <= p.low_stock_threshold');
  if (f.stockStatus === 'in_stock') where.push('p.stock_quantity > p.low_stock_threshold');
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const total = (await query(`SELECT COUNT(*)::int AS n FROM products p ${whereSql}`, params)).rows[0].n;
  const rows = (
    await query(
      `SELECT p.id, p.name, p.sku, p.price, p.cost_price, p.stock_quantity, p.low_stock_threshold, p.is_active, p.created_at, p.updated_at,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order LIMIT 1) AS image,
              ${STOCK_STATUS_SQL} AS stock_status
       FROM products p ${whereSql} ORDER BY p.name, p.id
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, f.limit, (f.page - 1) * f.limit],
    )
  ).rows;
  return { inventory: rows, pagination: { page: f.page, limit: f.limit, total, pages: Math.ceil(total / f.limit) } };
}

export async function getInventoryItem(productId: string) {
  const r = await query(
    `SELECT p.id, p.name, p.sku, p.stock_quantity, p.low_stock_threshold, p.is_active, p.archived_at, p.updated_at,
            ${STOCK_STATUS_SQL} AS stock_status
     FROM products p WHERE p.id = $1`,
    [productId],
  );
  if (!r.rowCount) throw new AppError('NOT_FOUND', 'Product not found');
  return r.rows[0];
}

export async function stockHistory(productId: string | undefined, limit: number) {
  const params: unknown[] = [];
  let where = '';
  if (productId) where = `WHERE it.product_id = $${params.push(productId)}`;
  const r = await query(
    `SELECT it.id, it.product_id, it.transaction_type, it.quantity, it.balance_after, it.ledger_version, it.reason,
            it.reference_id, it.reference_type, it.created_at,
            p.name AS product_name, p.sku AS product_sku,
            NULLIF(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), '') AS created_by_name
     FROM inventory_transactions it JOIN products p ON p.id = it.product_id LEFT JOIN users u ON u.id = it.created_by
     ${where} ORDER BY it.created_at DESC, it.id LIMIT $${params.push(limit)}`,
    params,
  );
  return r.rows;
}
