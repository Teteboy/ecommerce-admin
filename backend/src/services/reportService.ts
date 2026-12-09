/**
 * Structured reports for the AI API (master prompt §6.3 "Reports"). Every figure comes from
 * analyticsService; reports only arrange it into rows that can be rendered or exported as CSV.
 */
import * as a from './analyticsService';
import { listInventory } from './inventoryService';

export const REPORT_TYPES = ['sales', 'product-performance', 'inventory', 'order-status'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const PERIODS = ['daily', 'weekly', 'monthly'] as const;
export type ReportPeriod = (typeof PERIODS)[number];

const GROUP: Record<ReportPeriod, 'day' | 'week' | 'month'> = { daily: 'day', weekly: 'week', monthly: 'month' };
const DEFAULT_DAYS: Record<ReportPeriod, number> = { daily: 30, weekly: 84, monthly: 365 };

export interface Report {
  type: ReportType;
  title: string;
  period: a.Period;
  granularity: ReportPeriod | null;
  currency: string | null;
  generatedAt: string;
  summary: Record<string, unknown>;
  columns: string[];
  rows: (string | number | null)[][];
  notes: string[];
}

export function defaultReportPeriod(granularity: ReportPeriod): a.Period {
  return a.defaultPeriod(DEFAULT_DAYS[granularity]);
}

export async function buildReport(type: ReportType, period: a.Period, granularity: ReportPeriod = 'daily'): Promise<Report> {
  const generatedAt = new Date().toISOString();
  const notes = ['Revenue counts paid (or partially refunded) orders that are not cancelled or refunded.'];

  if (type === 'sales') {
    const [summary, series] = await Promise.all([a.salesSummary(period), a.salesSeries(period, GROUP[granularity])]);
    if (summary.excludedCurrencies.length) notes.push(`Orders in other currencies are excluded: ${summary.excludedCurrencies.map((e: any) => `${e.orders} in ${e.currency}`).join(', ')}.`);
    return {
      type,
      title: `${granularity[0].toUpperCase()}${granularity.slice(1)} sales`,
      period,
      granularity,
      currency: summary.currency,
      generatedAt,
      summary: { revenue: summary.revenue, paidOrders: summary.revenueOrders, allOrders: summary.orders, averageOrderValue: summary.averageOrderValue, tax: summary.tax },
      columns: ['period', 'orders', 'revenue', 'averageOrderValue', 'uniqueCustomers'],
      rows: series.map((s) => [s.period, s.ordersCount, s.revenue, s.averageOrderValue, s.uniqueCustomers]),
      notes,
    };
  }

  if (type === 'product-performance') {
    const [summary, top] = await Promise.all([a.salesSummary(period), a.topProducts(period, { limit: 100 })]);
    return {
      type,
      title: 'Product performance',
      period,
      granularity: null,
      currency: summary.currency,
      generatedAt,
      summary: { productsSold: top.length, revenue: summary.revenue },
      columns: ['productId', 'name', 'sku', 'quantitySold', 'orders', 'revenue'],
      rows: top.map((p: any) => [p.id, p.name, p.sku, p.quantity_sold, p.orders_count, p.revenue]),
      notes,
    };
  }

  if (type === 'inventory') {
    const [snapshot, turnover] = await Promise.all([a.inventorySnapshot(), a.inventoryTurnover(period, 100)]);
    const sold = new Map(turnover.map((t: any) => [t.id, t]));
    const rows: (string | number | null)[][] = [];
    for (let page = 1; ; page++) {
      const inv = await listInventory({ page, limit: 100 });
      for (const r of inv.inventory) {
        const t: any = sold.get(r.id);
        rows.push([r.id, r.name, r.sku, r.stock_quantity, r.low_stock_threshold, r.stock_status, t?.units_sold ?? 0, t?.daysOfCover ?? null]);
      }
      if (page >= inv.pagination.pages || page >= 50) break;
    }
    return {
      type,
      title: 'Inventory status',
      period,
      granularity: null,
      currency: null,
      generatedAt,
      summary: {
        activeProducts: snapshot.active_products,
        lowStock: snapshot.low_stock_products,
        outOfStock: snapshot.out_of_stock_products,
        totalUnits: snapshot.total_stock_quantity,
        stockValueAtCost: snapshot.stock_value_at_cost,
        productsWithoutCostPrice: snapshot.products_without_cost,
      },
      columns: ['productId', 'name', 'sku', 'stock', 'lowStockThreshold', 'stockStatus', 'unitsSoldInPeriod', 'daysOfCover'],
      rows,
      notes: ['Units sold count revenue orders in the period. Days of cover = stock ÷ average daily units sold (empty when nothing sold).'],
    };
  }

  const [status, payment] = await Promise.all([a.statusDistribution(period), a.paymentStatusDistribution(period)]);
  const total = Object.values(status).reduce((s, n) => s + n, 0);
  return {
    type,
    title: 'Order status distribution',
    period,
    granularity: null,
    currency: null,
    generatedAt,
    summary: { totalOrders: total, byPaymentStatus: payment },
    columns: ['status', 'orders', 'share'],
    rows: Object.entries(status).map(([k, n]) => [k, n, total ? Math.round((n / total) * 1000) / 10 : 0]),
    notes: ['Counts every order created in the period, whatever its currency.'],
  };
}

export function toCsv(report: Report): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; // no spreadsheet formulas
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [report.columns, ...report.rows].map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}
