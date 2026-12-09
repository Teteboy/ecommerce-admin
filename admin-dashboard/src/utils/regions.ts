/**
 * Country, currency and time-zone lists for the settings screen. Names come from the browser's
 * Intl data in the dashboard language, so they need no translation files.
 * The country list mirrors backend/src/lib/countries.ts (ISO 3166-1 alpha-2, 249 codes).
 */
export const COUNTRY_CODES: readonly string[] = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI ' +
  'BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN ' +
  'CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK ' +
  'FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM ' +
  'HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN ' +
  'KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ' +
  'ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP ' +
  'NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
  'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF ' +
  'TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI ' +
  'VN VU WF WS YE YT ZA ZM ZW '
)
  .trim()
  .split(' ')

/** Currencies with 3 decimals cannot be stored exactly (backend/src/lib/currency.ts). */
const THREE_DECIMALS = new Set(['BHD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'])

function displayNames(locale: string, type: 'region' | 'currency'): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([locale], { type })
  } catch {
    return null
  }
}

export interface Option {
  value: string
  title: string
}

export function countryOptions(locale: string): Option[] {
  const names = displayNames(locale, 'region')
  return COUNTRY_CODES.map((code) => ({ value: code, title: `${names?.of(code) ?? code} (${code})` })).sort((a, b) =>
    a.title.localeCompare(b.title, locale),
  )
}

export function currencyDecimals(code: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

/** Common currencies for African and European stores first, then every other supported code. */
const PREFERRED = ['XAF', 'XOF', 'NGN', 'GHS', 'KES', 'ZAR', 'MAD', 'EUR', 'USD', 'GBP', 'CAD', 'CHF']

export function currencyOptions(locale: string): Option[] {
  const names = displayNames(locale, 'currency')
  let all: string[]
  try {
    all = (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('currency')
  } catch {
    all = PREFERRED
  }
  const usable = all.filter((c) => !THREE_DECIMALS.has(c))
  const rest = usable.filter((c) => !PREFERRED.includes(c)).sort()
  return [...PREFERRED.filter((c) => usable.includes(c)), ...rest].map((code) => ({ value: code, title: `${code} · ${names?.of(code) ?? code}` }))
}

export function timeZones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone')
  } catch {
    return ['UTC', 'Africa/Douala', 'Africa/Lagos', 'Africa/Abidjan', 'Africa/Dakar', 'Africa/Kinshasa', 'Africa/Nairobi', 'Europe/Paris', 'Europe/Brussels', 'Europe/London', 'America/New_York']
  }
}

/** Step for a price input in this currency: 1 for XAF, 0.01 for EUR. */
export const priceStep = (code: string | undefined | null) => (code ? 1 / 10 ** currencyDecimals(code) : 0.01)
