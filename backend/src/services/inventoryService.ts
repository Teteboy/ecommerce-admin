/**
 * Inventory rules (BUG-10). Every stock change goes through `applyStockChange`:
 *  - runs inside the caller's transaction and locks the product row (no lost updates);
 *  - never lets stock go below zero (the request is rejected, not clamped);
 *  - writes a ledger row with the signed change and the resulting balance.
 */
import { PoolClient } from 'pg';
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
