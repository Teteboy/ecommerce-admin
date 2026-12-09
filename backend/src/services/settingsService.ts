/**
 * Persistent application settings (BUG-14).
 *
 * Settings are stored per section in `app_settings` and validated with zod.
 * Defaults are neutral: no country, currency or tax rate is assumed. Business settings that
 * other features depend on (currency, tax) are read through `getBusinessSettings()`.
 * Stage 7 replaces the business part with a typed store-settings model.
 */
import { z } from 'zod';
import { query, Queryable } from '../config/database';

const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'Use an ISO 4217 code such as XAF, EUR or USD');

export const settingsSchema = z.object({
  general: z
    .object({
      siteName: z.string().trim().min(1).max(100),
      siteUrl: z.union([z.literal(''), z.string().url().max(255)]),
      siteDescription: z.string().max(500),
      contactEmail: z.union([z.literal(''), z.string().email().max(255)]),
      timezone: z.string().max(64).refine((tz) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, 'Unknown IANA time zone'),
      language: z.enum(['en', 'fr']),
      currency: currencyCode,
    })
    .strict(),
  orders: z
    .object({
      /** Tax rate in percent applied to manual orders. 0 means no tax is added. */
      defaultTaxRate: z.number().min(0).max(100),
      taxLabel: z.string().max(30),
    })
    .strict(),
  inventory: z
    .object({
      defaultLowStockThreshold: z.number().int().min(0).max(1_000_000),
    })
    .strict(),
  notifications: z
    .object({
      lowStockAlerts: z.boolean(),
      orderNotifications: z.boolean(),
    })
    .strict(),
});

export type AppSettings = z.infer<typeof settingsSchema>;
export type SettingsSection = keyof AppSettings;

export const DEFAULT_SETTINGS: AppSettings = {
  general: {
    siteName: 'SCHEMACKOZO E-Commerce Manager',
    siteUrl: '',
    siteDescription: '',
    contactEmail: '',
    timezone: 'UTC',
    language: 'en',
    currency: 'USD',
  },
  orders: { defaultTaxRate: 0, taxLabel: 'Tax' },
  inventory: { defaultLowStockThreshold: 10 },
  notifications: { lowStockAlerts: true, orderNotifications: true },
};

const SECTIONS = Object.keys(DEFAULT_SETTINGS) as SettingsSection[];

export async function getSettings(db: Queryable = { query }): Promise<AppSettings> {
  const res = await db.query('SELECT key, value FROM app_settings WHERE key = ANY($1)', [SECTIONS]);
  const stored = Object.fromEntries(res.rows.map((r: { key: string; value: unknown }) => [r.key, r.value]));
  const merged: Record<string, unknown> = {};
  for (const s of SECTIONS) merged[s] = { ...DEFAULT_SETTINGS[s], ...((stored[s] as object) ?? {}) };
  // Upgraded installations have orders but no stored currency yet: keep the currency their orders use,
  // so existing amounts are not relabelled. New installations fall back to the neutral default.
  if (!(stored.general as { currency?: string } | undefined)?.currency) {
    const used = await db.query('SELECT currency FROM orders GROUP BY currency ORDER BY COUNT(*) DESC LIMIT 1');
    if (used.rowCount) (merged.general as { currency: string }).currency = used.rows[0].currency;
  }
  // Stored values were validated on write; parse again so older/partial rows fall back safely.
  const parsed = settingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export const partialSettingsSchema = z
  .object({
    general: settingsSchema.shape.general.partial(),
    orders: settingsSchema.shape.orders.partial(),
    inventory: settingsSchema.shape.inventory.partial(),
    notifications: settingsSchema.shape.notifications.partial(),
  })
  .partial()
  .strict();

export async function updateSettings(db: Queryable, input: unknown, userId: string): Promise<AppSettings> {
  const patch = partialSettingsSchema.parse(input);
  const current = await getSettings(db);
  const next = { ...current } as Record<SettingsSection, unknown>;
  for (const s of Object.keys(patch) as SettingsSection[]) next[s] = { ...current[s], ...patch[s] };
  const validated = settingsSchema.parse(next);
  for (const s of Object.keys(patch) as SettingsSection[]) {
    await db.query(
      `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, CURRENT_TIMESTAMP)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [s, JSON.stringify(validated[s]), userId],
    );
  }
  return validated;
}

export async function getBusinessSettings(db: Queryable = { query }) {
  const s = await getSettings(db);
  return { currency: s.general.currency, taxRatePercent: s.orders.defaultTaxRate, timezone: s.general.timezone };
}
