/**
 * Analytics routes (manager+). All figures come from services/analyticsService.ts (BUG-13):
 * no placeholder numbers, correct date filters, one currency at a time.
 * The client-writable `/activity` endpoint was removed (SEC-16).
 */
import express from 'express';
import { query as q } from 'express-validator';
import { requireManager } from '../middleware/auth';
import { asyncHandler, sendError, validate } from '../lib/http';
import * as a from '../services/analyticsService';

const router = express.Router();
router.use(requireManager);

const periodValidators = [
  q('startDate').optional().isDate({ format: 'YYYY-MM-DD', strictMode: true }),
  q('endDate').optional().isDate({ format: 'YYYY-MM-DD', strictMode: true }),
  q('currency').optional().matches(/^[A-Z]{3}$/),
];

function periodFrom(query: Record<string, unknown>, defaultDays = 30): a.Period {
  const def = a.defaultPeriod(defaultDays);
  const p = { start: (query.startDate as string) || def.start, end: (query.endDate as string) || def.end };
  if (Date.parse(p.end) < Date.parse(p.start)) throw Object.assign(new Error('range'), { invalidRange: true });
  if ((Date.parse(p.end) - Date.parse(p.start)) / 86_400_000 > 3660) throw Object.assign(new Error('range'), { invalidRange: true });
  return p;
}

const withPeriod =
  (fn: (req: any, res: any, p: a.Period) => Promise<unknown>) =>
  asyncHandler(async (req, res) => {
    let p: a.Period;
    try {
      p = periodFrom(req.query);
    } catch {
      return sendError(res, 'VALIDATION_FAILED', 'endDate must be on or after startDate and the range at most 10 years.');
    }
    await fn(req, res, p);
  });

router.get(
  '/dashboard/overview',
  asyncHandler(async (_req, res) => {
    const last30 = a.defaultPeriod(30);
    const [summary, products, customers, recent, top, series, status] = await Promise.all([
      a.salesSummary(last30),
      a.inventorySnapshot(),
      a.customerOverview(last30),
      a.recentOrders(10),
      a.topProducts(last30, { limit: 5 }),
      a.salesSeries(last30, 'day'),
      a.statusDistribution(last30),
    ]);
    res.json({
      success: true,
      data: {
        period: last30,
        currency: summary.currency,
        excludedCurrencies: summary.excludedCurrencies,
        overview: {
          orders: {
            total: summary.orders,
            pending: status.pending,
            completed: status.delivered,
            paid: summary.revenueOrders,
            revenue30Days: summary.revenue,
            averageOrderValue: summary.averageOrderValue,
          },
          products: {
            total: products.total_products,
            active: products.active_products,
            lowStock: products.low_stock_products,
            outOfStock: products.out_of_stock_products,
            totalStock: products.total_stock_quantity,
          },
          customers: { total: customers.total_customers, new30Days: customers.new_customers },
        },
        recentOrders: recent,
        topProducts: top,
        salesByDate: series,
      },
    });
  }),
);

router.get(
  '/sales',
  ...periodValidators,
  q('groupBy').optional().isIn(['day', 'week', 'month']),
  validate,
  withPeriod(async (req, res, p) => {
    const currency = req.query.currency as string | undefined;
    const [summary, sales, products, categories] = await Promise.all([
      a.salesSummary(p, currency),
      a.salesSeries(p, (req.query.groupBy as 'day' | 'week' | 'month') || 'day', currency),
      a.topProducts(p, { limit: 20, currency }),
      a.categoryPerformance(p, currency),
    ]);
    res.json({ success: true, data: { period: p, groupBy: req.query.groupBy || 'day', summary, sales, productPerformance: products, categoryPerformance: categories } });
  }),
);

router.get(
  '/customers',
  ...periodValidators,
  validate,
  withPeriod(async (_req, res, p) => {
    const [overview, acquisition] = await Promise.all([a.customerOverview(p), a.newCustomers(p)]);
    res.json({ success: true, data: { period: p, overview, customerAcquisition: acquisition } });
  }),
);

router.get(
  '/inventory',
  ...periodValidators,
  validate,
  withPeriod(async (_req, res, p) => {
    const [snapshot, turnover, alerts] = await Promise.all([a.inventorySnapshot(), a.inventoryTurnover(p), a.lowStock(undefined, 20)]);
    res.json({ success: true, data: { period: p, stockLevels: snapshot, inventoryTurnover: turnover, stockAlerts: alerts } });
  }),
);

router.get(
  '/comprehensive',
  ...periodValidators,
  validate,
  withPeriod(async (req, res, p) => {
    const currency = req.query.currency as string | undefined;
    const prev = a.previousPeriod(p);
    const [cur, before, custCur, custPrev, top, revenue, newCust, status] = await Promise.all([
      a.salesSummary(p, currency),
      a.salesSummary(prev, currency),
      a.customerOverview(p),
      a.customerOverview(prev),
      a.topProducts(p, { limit: 10, currency }),
      a.salesSeries(p, 'day', currency),
      a.newCustomers(p),
      a.statusDistribution(p),
    ]);
    res.json({
      success: true,
      data: {
        period: p,
        comparisonPeriod: prev,
        currency: cur.currency,
        excludedCurrencies: cur.excludedCurrencies,
        metrics: {
          totalOrders: cur.orders,
          totalRevenue: cur.revenue,
          newCustomers: custCur.new_customers,
          totalCustomers: custCur.total_customers,
          averageOrderValue: cur.averageOrderValue,
          // Real period-over-period change in percent; null when the previous period had nothing to compare with.
          orderGrowth: a.growth(cur.orders, before.orders),
          revenueGrowth: a.growth(cur.revenue, before.revenue),
          customerGrowth: a.growth(custCur.new_customers, custPrev.new_customers),
          aovGrowth: a.growth(cur.averageOrderValue, before.averageOrderValue),
        },
        topProducts: top,
        revenueChart: { labels: revenue.map((r) => r.period), data: revenue.map((r) => r.revenue) },
        customerChart: { labels: newCust.map((r: any) => r.date), data: newCust.map((r: any) => r.new_customers) },
        statusDistribution: status,
      },
    });
  }),
);

export default router;
