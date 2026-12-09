/**
 * Analytics (BUG-13). Every figure comes from a database calculation; nothing is estimated.
 *
 * Definitions (decision D5, documented in docs/IMPLEMENTATION_PLAN.md):
 *  - Revenue = `orders.total` of orders whose payment_status is 'paid' or 'partially_refunded'
 *    and whose status is not 'cancelled' or 'refunded'. Tax is included, as stored on the order.
 *  - Money figures are computed in ONE currency (the store currency from settings by default).
 *    Orders in other currencies are never added in; their count is reported in `excludedCurrencies`.
 *  - Date ranges are whole days in the store time zone, start and end inclusive.
 *  - Growth compares a period with the immediately preceding period of the same length.
 *    When the previous value is 0, growth is null (undefined), not an invented number.
 */
import { query } from '../config/database';
import { getBusinessSettings } from './settingsService';

export const REVENUE_ORDER = `o.payment_status IN ('paid', 'partially_refunded') AND o.status NOT IN ('cancelled', 'refunded')`;

export interface Period {
  start: string; // YYYY-MM-DD, inclusive
  end: string; // YYYY-MM-DD, inclusive
}

const DAY_MS = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function defaultPeriod(days = 30, today = new Date()): Period {
  const end = iso(today);
  const start = iso(new Date(Date.parse(end) - (days - 1) * DAY_MS));
  return { start, end };
}

export function previousPeriod(p: Period): Period {
  const len = Math.round((Date.parse(p.end) - Date.parse(p.start)) / DAY_MS) + 1;
  const end = iso(new Date(Date.parse(p.start) - DAY_MS));
  const start = iso(new Date(Date.parse(end) - (len - 1) * DAY_MS));
  return { start, end };
}

export function assertValidPeriod(p: Period) {
  if (Date.parse(p.end) < Date.parse(p.start)) throw new Error('endDate must not be before startDate');
}

/** SQL for "column falls within the period" in time zone $tz. Pushes params and returns the clause. */
function inPeriod(column: string, params: unknown[], p: Period, tzIndex: number): string {
  const s = params.push(p.start);
  const e = params.push(p.end);
  return `${column} >= ($${s}::date::timestamp AT TIME ZONE $${tzIndex}) AND ${column} < (($${e}::date + 1)::timestamp AT TIME ZONE $${tzIndex})`;
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const money = (v: unknown) => Math.round(num(v) * 100) / 100;
export const growth = (current: number, previous: number): number | null =>
  previous === 0 ? null : Math.round(((current - previous) / previous) * 1000) / 10;

async function context(currency?: string) {
  const s = await getBusinessSettings();
  return { currency: currency ?? s.currency, timezone: s.timezone };
}

async function excludedCurrencies(p: Period, currency: string, timezone: string) {
  const params: unknown[] = [timezone, currency];
  const r = await query(
    `SELECT o.currency, COUNT(*)::int AS orders FROM orders o
     WHERE o.currency <> $2 AND ${inPeriod('o.created_at', params, p, 1)} GROUP BY o.currency ORDER BY o.currency`,
    params,
  );
  return r.rows;
}

export async function salesSummary(p: Period, currency?: string) {
  const ctx = await context(currency);
  const params: unknown[] = [ctx.timezone, ctx.currency];
  const r = await query(
    `SELECT COUNT(*)::int AS orders,
            COUNT(*) FILTER (WHERE ${REVENUE_ORDER})::int AS revenue_orders,
            COALESCE(SUM(o.total) FILTER (WHERE ${REVENUE_ORDER}), 0) AS revenue,
            COALESCE(SUM(o.tax_amount) FILTER (WHERE ${REVENUE_ORDER}), 0) AS tax,
            COUNT(DISTINCT o.customer_id) FILTER (WHERE ${REVENUE_ORDER})::int AS customers
     FROM orders o WHERE o.currency = $2 AND ${inPeriod('o.created_at', params, p, 1)}`,
    params,
  );
  const row = r.rows[0];
  const revenue = money(row.revenue);
  return {
    period: p,
    currency: ctx.currency,
    orders: row.orders,
    revenueOrders: row.revenue_orders,
    revenue,
    tax: money(row.tax),
    averageOrderValue: row.revenue_orders ? money(revenue / row.revenue_orders) : 0,
    uniqueCustomers: row.customers,
    excludedCurrencies: await excludedCurrencies(p, ctx.currency, ctx.timezone),
  };
}

export async function salesSeries(p: Period, groupBy: 'day' | 'week' | 'month', currency?: string) {
  const ctx = await context(currency);
  const unit = { day: 'day', week: 'week', month: 'month' }[groupBy]; // allow-listed identifier
  const params: unknown[] = [ctx.timezone, ctx.currency];
  const r = await query(
    `SELECT to_char(date_trunc('${unit}', o.created_at AT TIME ZONE $1), 'YYYY-MM-DD') AS period,
            COUNT(*)::int AS orders_count,
            COALESCE(SUM(o.total), 0) AS revenue,
            COUNT(DISTINCT o.customer_id)::int AS unique_customers
     FROM orders o
     WHERE o.currency = $2 AND ${REVENUE_ORDER} AND ${inPeriod('o.created_at', params, p, 1)}
     GROUP BY 1 ORDER BY 1`,
    params,
  );
  return r.rows.map((x: any) => ({
    period: x.period,
    ordersCount: x.orders_count,
    revenue: money(x.revenue),
    averageOrderValue: x.orders_count ? money(num(x.revenue) / x.orders_count) : 0,
    uniqueCustomers: x.unique_customers,
  }));
}

export async function topProducts(p: Period, options: { limit?: number; by?: 'revenue' | 'quantity'; currency?: string } = {}) {
  const ctx = await context(options.currency);
  const params: unknown[] = [ctx.timezone, ctx.currency];
  const order = options.by === 'quantity' ? 'quantity_sold DESC, revenue DESC' : 'revenue DESC, quantity_sold DESC';
  const r = await query(
    `SELECT oi.product_id AS id, MAX(oi.product_name) AS name, MAX(oi.sku) AS sku,
            SUM(oi.quantity)::int AS quantity_sold, COALESCE(SUM(oi.total), 0) AS revenue,
            COUNT(DISTINCT o.id)::int AS orders_count
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.currency = $2 AND ${REVENUE_ORDER} AND ${inPeriod('o.created_at', params, p, 1)}
     GROUP BY oi.product_id
     ORDER BY ${order}
     LIMIT $${params.push(Math.min(options.limit ?? 10, 100))}`,
    params,
  );
  return r.rows.map((x: any) => ({ ...x, revenue: money(x.revenue) }));
}

export async function categoryPerformance(p: Period, currency?: string) {
  const ctx = await context(currency);
  const params: unknown[] = [ctx.timezone, ctx.currency];
  const r = await query(
    `SELECT c.id, c.name AS category_name, COUNT(DISTINCT oi.product_id)::int AS products_count,
            SUM(oi.quantity)::int AS quantity_sold, COALESCE(SUM(oi.total), 0) AS revenue
     FROM categories c
     JOIN product_categories pc ON pc.category_id = c.id
     JOIN order_items oi ON oi.product_id = pc.product_id
     JOIN orders o ON o.id = oi.order_id
     WHERE o.currency = $2 AND ${REVENUE_ORDER} AND ${inPeriod('o.created_at', params, p, 1)}
     GROUP BY c.id, c.name ORDER BY revenue DESC`,
    params,
  );
  return r.rows.map((x: any) => ({ ...x, revenue: money(x.revenue) }));
}

export async function statusDistribution(p: Period) {
  const { timezone } = await context();
  const params: unknown[] = [timezone];
  const r = await query(
    `SELECT o.status, COUNT(*)::int AS count FROM orders o WHERE ${inPeriod('o.created_at', params, p, 1)} GROUP BY o.status`,
    params,
  );
  const out: Record<string, number> = { pending: 0, confirmed: 0, processing: 0, shipped: 0, delivered: 0, cancelled: 0, refunded: 0 };
  for (const row of r.rows) out[row.status] = row.count;
  return out;
}

export async function newCustomers(p: Period) {
  const { timezone } = await context();
  const params: unknown[] = [timezone];
  const r = await query(
    `SELECT to_char((c.created_at AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS date, COUNT(*)::int AS new_customers
     FROM customers c WHERE c.anonymized_at IS NULL AND ${inPeriod('c.created_at', params, p, 1)} GROUP BY 1 ORDER BY 1`,
    params,
  );
  return r.rows;
}

export async function inventorySnapshot() {
  const r = await query(
    `SELECT COUNT(*)::int AS total_products,
            COUNT(*) FILTER (WHERE is_active)::int AS active_products,
            COUNT(*) FILTER (WHERE is_active AND stock_quantity > 0 AND stock_quantity <= low_stock_threshold)::int AS low_stock_products,
            COUNT(*) FILTER (WHERE is_active AND stock_quantity = 0)::int AS out_of_stock_products,
            COALESCE(SUM(stock_quantity) FILTER (WHERE is_active), 0)::bigint AS total_stock_quantity,
            COALESCE(SUM(stock_quantity * cost_price) FILTER (WHERE is_active AND cost_price IS NOT NULL), 0) AS stock_value_at_cost,
            COUNT(*) FILTER (WHERE is_active AND cost_price IS NULL)::int AS products_without_cost
     FROM products WHERE archived_at IS NULL`,
  );
  const x = r.rows[0];
  return { ...x, total_stock_quantity: num(x.total_stock_quantity), stock_value_at_cost: money(x.stock_value_at_cost) };
}

export async function lowStock(threshold?: number, limit = 100) {
  const params: unknown[] = [];
  const cond =
    threshold !== undefined ? `stock_quantity < $${params.push(threshold)}` : 'stock_quantity <= low_stock_threshold';
  const r = await query(
    `SELECT id, name, sku, stock_quantity, low_stock_threshold,
            CASE WHEN stock_quantity = 0 THEN 'out_of_stock' ELSE 'low_stock' END AS alert_level
     FROM products WHERE is_active AND archived_at IS NULL AND ${cond}
     ORDER BY stock_quantity ASC, name LIMIT $${params.push(Math.min(limit, 500))}`,
    params,
  );
  return r.rows;
}

/** Units sold per product in the period (revenue orders only) and days of cover at that rate. */
export async function inventoryTurnover(p: Period, limit = 20) {
  const { timezone } = await context();
  const params: unknown[] = [timezone];
  const days = Math.round((Date.parse(p.end) - Date.parse(p.start)) / DAY_MS) + 1;
  const r = await query(
    `SELECT pr.id, pr.name, pr.sku, pr.stock_quantity, COALESCE(s.sold, 0)::int AS units_sold
     FROM products pr
     LEFT JOIN (
       SELECT oi.product_id, SUM(oi.quantity) AS sold FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE ${REVENUE_ORDER} AND ${inPeriod('o.created_at', params, p, 1)} GROUP BY oi.product_id
     ) s ON s.product_id = pr.id
     WHERE pr.is_active AND pr.archived_at IS NULL
     ORDER BY units_sold DESC, pr.name LIMIT $${params.push(Math.min(limit, 100))}`,
    params,
  );
  return r.rows.map((x: any) => ({
    ...x,
    periodDays: days,
    daysOfCover: x.units_sold > 0 ? Math.round((x.stock_quantity / (x.units_sold / days)) * 10) / 10 : null,
  }));
}

export async function customerOverview(p: Period) {
  const { timezone } = await context();
  const params: unknown[] = [timezone];
  const r = await query(
    `SELECT COUNT(*)::int AS total_customers,
            COUNT(*) FILTER (WHERE ${inPeriod('c.created_at', params, p, 1)})::int AS new_customers
     FROM customers c WHERE c.anonymized_at IS NULL`,
    params,
  );
  const repeat = await query(
    `SELECT COUNT(*) FILTER (WHERE n > 1)::int AS repeat_customers, COUNT(*) FILTER (WHERE n = 1)::int AS one_time_customers
     FROM (SELECT o.customer_id, COUNT(*) AS n FROM orders o WHERE o.customer_id IS NOT NULL AND ${REVENUE_ORDER} GROUP BY o.customer_id) t`,
  );
  return { ...r.rows[0], ...repeat.rows[0] };
}

/** Recent orders without personal data beyond the name/e-mail already shown on the dashboard. */
export async function recentOrders(limit = 10) {
  const r = await query(
    `SELECT o.id, o.order_number, o.total, o.currency, o.status, o.payment_status, o.created_at,
            c.email AS customer_email, c.first_name, c.last_name
     FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
     ORDER BY o.created_at DESC LIMIT $1`,
    [Math.min(limit, 50)],
  );
  return r.rows.map((x: any) => ({ ...x, total: money(x.total) }));
}

export async function paymentStatusDistribution(p: Period) {
  const { timezone } = await context();
  const params: unknown[] = [timezone];
  const r = await query(
    `SELECT o.payment_status, COUNT(*)::int AS count FROM orders o WHERE ${inPeriod('o.created_at', params, p, 1)} GROUP BY o.payment_status`,
    params,
  );
  const out: Record<string, number> = { pending: 0, paid: 0, failed: 0, refunded: 0, partially_refunded: 0 };
  for (const row of r.rows) out[row.payment_status] = row.count;
  return out;
}
