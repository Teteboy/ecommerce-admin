/**
 * Store settings (Stage 7).
 *
 * Stored per section in `app_settings` (JSONB) and validated with zod on every write and read.
 * Sections:
 *   general        store identity, contact, address, country, currency, time zone, language
 *   tax            mode (none / exclusive / inclusive), label and rates
 *   inventory      default low-stock threshold for new products
 *   notifications  in-dashboard notifications
 * Defaults are neutral: no country, currency or tax rate is assumed for the store.
 */
import { z } from 'zod';
import { query, Queryable } from '../config/database';
import { storeCurrencyProblem } from '../lib/currency';
import { isCountryCode } from '../lib/countries';

const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const text = (max: number) => z.string().trim().max(max);

export const taxRateSchema = z
  .object({
    name: z.string().trim().min(1, 'Name the rate, e.g. "TVA 19.25 %"').max(50),
    rate: z
      .number()
      .min(0)
      .max(100)
      .refine((r) => Math.abs(r * 1000 - Math.round(r * 1000)) < 1e-6, 'At most 3 decimal places'),
    isDefault: z.boolean(),
  })
  .strict();

export const settingsSchema = z.object({
  general: z
    .object({
      siteName: z.string().trim().min(1).max(100),
      legalName: text(200),
      siteUrl: z.union([z.literal(''), z.string().url().max(255)]),
      siteDescription: text(500),
      contactEmail: z.union([z.literal(''), z.string().email().max(255)]),
      contactPhone: z.union([z.literal(''), z.string().trim().regex(/^[+0-9 ()./-]{6,40}$/, 'Digits, spaces and + ( ) . / - only')]),
      address: z
        .object({ line1: text(200), line2: text(200), city: text(100), region: text(100), postalCode: text(20) })
        .strict(),
      country: z.union([z.literal(''), z.string().refine(isCountryCode, 'Use an ISO 3166-1 country code such as CM, FR or BE')]),
      timezone: z.string().max(64).refine(isTimeZone, 'Unknown IANA time zone'),
      language: z.enum(['en', 'fr']),
      currency: z.string().superRefine((code, ctx) => {
        const problem = storeCurrencyProblem(code);
        if (problem) ctx.addIssue({ code: 'custom', message: problem });
      }),
    })
    .strict(),
  tax: z
    .object({
      mode: z.enum(['none', 'exclusive', 'inclusive']),
      label: z.string().trim().min(1).max(30),
      rates: z.array(taxRateSchema).max(20),
    })
    .strict()
    .superRefine((t, ctx) => {
      const defaults = t.rates.filter((r) => r.isDefault).length;
      if (t.mode !== 'none' && t.rates.length === 0) ctx.addIssue({ code: 'custom', path: ['rates'], message: 'Add at least one tax rate, or choose "No tax".' });
      if (t.rates.length && defaults !== 1) ctx.addIssue({ code: 'custom', path: ['rates'], message: 'Mark exactly one rate as the default.' });
      const names = t.rates.map((r) => r.name.toLowerCase());
      if (new Set(names).size !== names.length) ctx.addIssue({ code: 'custom', path: ['rates'], message: 'Each rate needs a different name.' });
    }),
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
export type TaxMode = AppSettings['tax']['mode'];

export const DEFAULT_SETTINGS: AppSettings = {
  general: {
    siteName: 'SCHEMACKOZO E-Commerce Manager',
    legalName: '',
    siteUrl: '',
    siteDescription: '',
    contactEmail: '',
    contactPhone: '',
    address: { line1: '', line2: '', city: '', region: '', postalCode: '' },
    country: '',
    timezone: 'UTC',
    language: 'en',
    currency: 'USD',
  },
  tax: { mode: 'none', label: 'Tax', rates: [] },
  inventory: { defaultLowStockThreshold: 10 },
  notifications: { lowStockAlerts: true, orderNotifications: true },
};

const SECTIONS = Object.keys(DEFAULT_SETTINGS) as SettingsSection[];

function mergeSection<S extends SettingsSection>(section: S, stored: unknown): AppSettings[S] {
  const base = DEFAULT_SETTINGS[section] as Record<string, unknown>;
  const value = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...base, ...value };
  // Nested objects are merged too, so sections saved by older versions gain the new fields.
  for (const [k, v] of Object.entries(base)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) merged[k] = { ...(v as object), ...((value[k] as object) ?? {}) };
  }
  return merged as AppSettings[S];
}

export async function getSettings(db: Queryable = { query }): Promise<AppSettings> {
  const res = await db.query('SELECT key, value FROM app_settings WHERE key = ANY($1)', [SECTIONS]);
  const stored = Object.fromEntries(res.rows.map((r: { key: string; value: unknown }) => [r.key, r.value]));
  const merged = Object.fromEntries(SECTIONS.map((s) => [s, mergeSection(s, stored[s])])) as AppSettings;
  // Upgraded installations have orders but no stored currency yet: keep the currency their orders
  // use, so existing amounts are not relabelled. New installations fall back to the neutral default.
  if (!(stored.general as { currency?: string } | undefined)?.currency) {
    const used = await db.query('SELECT currency FROM orders GROUP BY currency ORDER BY COUNT(*) DESC LIMIT 1');
    if (used.rowCount) merged.general.currency = used.rows[0].currency;
  }
  // Each section is validated on its own, so one invalid stored section cannot reset the others.
  const out = {} as Record<SettingsSection, unknown>;
  for (const s of SECTIONS) {
    const parsed = settingsSchema.shape[s].safeParse(merged[s]);
    out[s] = parsed.success ? parsed.data : DEFAULT_SETTINGS[s];
  }
  return out as AppSettings;
}

export const partialSettingsSchema = z
  .object({
    general: z.record(z.string(), z.unknown()),
    tax: z.record(z.string(), z.unknown()),
    inventory: z.record(z.string(), z.unknown()),
    notifications: z.record(z.string(), z.unknown()),
  })
  .partial()
  .strict();

export async function updateSettings(db: Queryable, input: unknown, userId: string): Promise<AppSettings> {
  const patch = partialSettingsSchema.parse(input);
  const current = await getSettings(db);
  const next = { ...current } as Record<SettingsSection, unknown>;
  for (const s of Object.keys(patch) as SettingsSection[]) {
    next[s] = mergeSection(s, { ...(current[s] as object), ...(patch[s] as object) });
  }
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

/** The tax rate orders use: the default rate, or none. */
export function defaultTax(tax: AppSettings['tax']): { mode: TaxMode; ratePercent: number; label: string } {
  if (tax.mode === 'none') return { mode: 'none', ratePercent: 0, label: tax.label };
  const rate = tax.rates.find((r) => r.isDefault) ?? tax.rates[0];
  return { mode: tax.mode, ratePercent: rate ? rate.rate : 0, label: tax.label };
}

export async function getBusinessSettings(db: Queryable = { query }) {
  const s = await getSettings(db);
  const tax = defaultTax(s.tax);
  return {
    currency: s.general.currency,
    timezone: s.general.timezone,
    country: s.general.country,
    language: s.general.language,
    taxMode: tax.mode,
    taxRatePercent: tax.ratePercent,
    taxLabel: tax.label,
    defaultLowStockThreshold: s.inventory.defaultLowStockThreshold,
  };
}
