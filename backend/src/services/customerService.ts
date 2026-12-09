/**
 * Customer queries shared by the dashboard API and the AI API.
 * Order count, amount spent and last order are computed from orders (DB-03); the amount spent
 * only counts revenue orders in the store currency (see analyticsService.REVENUE_ORDER).
 */
import { query } from '../config/database';
import { AppError } from '../lib/http';
import { REVENUE_ORDER } from './analyticsService';
import { getBusinessSettings } from './settingsService';

const STATS = (currencyParam: string) => `
  (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled') AS total_orders,
  (SELECT COALESCE(SUM(o.total), 0) FROM orders o WHERE o.customer_id = c.id AND o.currency = ${currencyParam} AND ${REVENUE_ORDER}) AS total_spent,
  (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id) AS last_order_date`;

export async function listCustomers(f: { page: number; limit: number; search?: string }) {
  const { currency } = await getBusinessSettings();
  // $1 is always the currency (used by the STATS sub-queries); filters start at $2.
  const params: unknown[] = [currency];
  const where = ['c.anonymized_at IS NULL'];
  if (f.search) {
    const i = params.push(`%${f.search}%`);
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
      [...params, f.limit, (f.page - 1) * f.limit],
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
  return { customers: rows, currency, stats, pagination: { page: f.page, limit: f.limit, total, pages: Math.ceil(total / f.limit) } };
}

export async function getCustomer(id: string) {
  const { currency } = await getBusinessSettings();
  const r = await query(
    `SELECT c.id, c.email, c.first_name, c.last_name, c.phone, c.company, c.accepts_marketing, c.tax_exempt,
            c.created_at, c.updated_at, ${STATS('$2')},
            COALESCE((SELECT json_agg(json_build_object('id', ca.id, 'type', ca.type, 'firstName', ca.first_name, 'lastName', ca.last_name,
               'company', ca.company, 'addressLine1', ca.address_line_1, 'addressLine2', ca.address_line_2, 'city', ca.city,
               'state', ca.state, 'postalCode', ca.postal_code, 'country', ca.country, 'phone', ca.phone, 'isDefault', ca.is_default))
              FROM customer_addresses ca WHERE ca.customer_id = c.id), '[]'::json) AS addresses
     FROM customers c WHERE c.id = $1 AND c.anonymized_at IS NULL`,
    [id, currency],
  );
  if (!r.rowCount) throw new AppError('NOT_FOUND', 'Customer not found');
  return { ...r.rows[0], currency };
}

export async function assertCustomerExists(id: string) {
  const r = await query('SELECT 1 FROM customers WHERE id = $1', [id]);
  if (!r.rowCount) throw new AppError('NOT_FOUND', 'Customer not found');
}
