/**
 * Settings routes (admin+). Settings are persisted and validated (BUG-14).
 * The former `/backup` and `/cache/clear` endpoints reported success without doing anything;
 * they now answer 501 with an explanation. Backups are made with scripts/backup.sh (Stage 5).
 */
import express, { Response } from 'express';
import { ZodError } from 'zod';
import { query, withTransaction } from '../config/database';
import { AuthRequest, requireAdmin } from '../middleware/auth';
import { asyncHandler, sendError } from '../lib/http';
import { userActor, writeAudit } from '../lib/audit';
import { defaultTax, getSettings, updateSettings } from '../services/settingsService';
import { currencyDecimals } from '../lib/currency';
import { APP_VERSION } from '../lib/version';

const router = express.Router();

/**
 * Display settings every staff member needs (store name, currency and its decimals, time zone,
 * language, country, tax mode and default rate).
 * Declared before the admin guard on purpose; it exposes nothing sensitive.
 */
router.get(
  '/business',
  asyncHandler(async (_req, res) => {
    const s = await getSettings();
    const tax = defaultTax(s.tax);
    res.json({
      success: true,
      data: {
        siteName: s.general.siteName,
        currency: s.general.currency,
        currencyDecimals: currencyDecimals(s.general.currency),
        timezone: s.general.timezone,
        language: s.general.language,
        country: s.general.country,
        taxMode: tax.mode,
        taxLabel: tax.label,
        defaultTaxRate: tax.ratePercent,
        defaultLowStockThreshold: s.inventory.defaultLowStockThreshold,
      },
    });
  }),
);

router.use(requireAdmin);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: await getSettings() });
  }),
);

router.put(
  '/',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    try {
      const saved = await withTransaction(async (db) => {
        const s = await updateSettings(db, req.body, req.user!.id);
        await writeAudit(
          { actor: userActor(req), action: 'settings.updated', targetType: 'settings', details: { sections: Object.keys(req.body ?? {}) }, req },
          db,
        );
        return s;
      });
      res.json({ success: true, message: 'Settings saved', data: saved });
    } catch (err) {
      if (err instanceof ZodError) {
        return sendError(
          res,
          'VALIDATION_FAILED',
          'Some settings are invalid',
          err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
        );
      }
      throw err;
    }
  }),
);

router.get(
  '/system',
  asyncHandler(async (_req, res) => {
    const migrations = await query('SELECT version, name, applied_at FROM schema_migrations ORDER BY version').catch(() => ({ rows: [] }));
    res.json({
      success: true,
      data: {
        version: APP_VERSION,
        nodeVersion: process.version,
        uptimeSeconds: Math.round(process.uptime()),
        migrations: migrations.rows,
      },
    });
  }),
);

router.get(
  '/database',
  asyncHandler(async (_req, res) => {
    const r = await query(`
      SELECT (SELECT COUNT(*) FROM users)::int AS users,
             (SELECT COUNT(*) FROM products WHERE archived_at IS NULL)::int AS products,
             (SELECT COUNT(*) FROM orders)::int AS orders,
             (SELECT COUNT(*) FROM customers WHERE anonymized_at IS NULL)::int AS customers,
             pg_size_pretty(pg_database_size(current_database())) AS size,
             pg_database_size(current_database())::bigint AS size_bytes`);
    const x = r.rows[0];
    res.json({
      success: true,
      data: {
        tables: { users: x.users, products: x.products, orders: x.orders, customers: x.customers },
        database: { size: x.size, sizeBytes: Number(x.size_bytes) },
      },
    });
  }),
);

router.post('/cache/clear', (_req, res) => {
  sendError(res, 'NOT_IMPLEMENTED', 'There is no server cache to clear in this version.');
});

router.post('/backup', (_req, res) => {
  sendError(res, 'NOT_IMPLEMENTED', 'Backups are created on the server with scripts/backup.sh. See docs/BACKUP_AND_RESTORATION.md.');
});

export default router;
