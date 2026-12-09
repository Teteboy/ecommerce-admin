/**
 * Formatting helpers. Currency is always explicit: amounts are never shown with a
 * hard-coded symbol, and XAF/EUR/USD use their own conventions (XAF has no decimals).
 */
/**
 * The first of the browser's languages that Intl accepts, or "en". Browsers can report values
 * Intl rejects (e.g. "C" or POSIX-style tags from the system locale), which would otherwise throw
 * a RangeError and break every page that formats a number.
 */
export function safeLocale(candidates: readonly (string | undefined | null)[]): string {
  for (const c of candidates) {
    if (!c) continue
    try {
      const [canonical] = Intl.getCanonicalLocales(c)
      if (canonical && Intl.NumberFormat.supportedLocalesOf(canonical).length) return canonical
    } catch {
      // not a valid BCP 47 tag; try the next one
    }
  }
  return 'en'
}

export const LOCALE =
  typeof navigator !== 'undefined' ? safeLocale([...(navigator.languages ?? []), navigator.language]) : 'en'

export const toNumber = (v: unknown): number => {
  if (v === null || v === undefined || v === '') return 0
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) ? n : 0
}

export function formatMoney(amount: unknown, currency: string | undefined | null, locale = LOCALE): string {
  const n = toNumber(amount)
  if (!currency) return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n)
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(n)
  } catch {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n)} ${currency}`
  }
}

export function formatNumber(n: unknown, locale = LOCALE): string {
  return new Intl.NumberFormat(locale).format(toNumber(n))
}

export function formatDate(value: string | Date | null | undefined, timeZone?: string, withTime = false): string {
  if (!value) return '—'
  const d = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(d.getTime())) return '—'
  try {
    return new Intl.DateTimeFormat(LOCALE, {
      dateStyle: 'medium',
      ...(withTime ? { timeStyle: 'short' } : {}),
      ...(timeZone ? { timeZone } : {}),
    }).format(d)
  } catch {
    return d.toLocaleDateString()
  }
}

export function formatPercent(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—'
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`
}

export const fullName = (first?: string | null, last?: string | null, fallback = '—') =>
  [first, last].filter(Boolean).join(' ') || fallback

export const STATUS_COLORS: Record<string, string> = {
  pending: 'warning',
  confirmed: 'info',
  processing: 'info',
  shipped: 'primary',
  delivered: 'success',
  cancelled: 'error',
  refunded: 'secondary',
  paid: 'success',
  failed: 'error',
  partially_refunded: 'secondary',
}

export const humanize = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

/** Today and N-1 days back as YYYY-MM-DD (local calendar). */
export function lastNDays(days: number): { startDate: string; endDate: string } {
  const end = new Date()
  const start = new Date(end)
  start.setDate(end.getDate() - (days - 1))
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { startDate: iso(start), endDate: iso(end) }
}
