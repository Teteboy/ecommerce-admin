/**
 * Currency rules (Stage 7). ISO 4217 codes and their decimal places come from the runtime's ICU
 * data (the same source browsers use), so XAF, XOF, RWF… have no decimals and EUR, USD… have two.
 *
 * Money columns store two decimals. The six currencies with three decimals (BHD, JOD, KWD, LYD,
 * OMR, TND) are therefore refused as a store currency instead of being rounded silently.
 */
import { AppError } from './http';

const SUPPORTED = new Set<string>(Intl.supportedValuesOf('currency'));
const STORAGE_DECIMALS = 2;

export function isKnownCurrency(code: string): boolean {
  return /^[A-Z]{3}$/.test(code) && SUPPORTED.has(code);
}

/** Decimal places used for amounts in this currency (0 for XAF, 2 for EUR). */
export function currencyDecimals(code: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Why a code cannot be the store currency, or null when it can. */
export function storeCurrencyProblem(code: string): string | null {
  if (!isKnownCurrency(code)) return `"${code}" is not an ISO 4217 currency code (for example XAF, EUR or USD).`;
  if (currencyDecimals(code) > STORAGE_DECIMALS) return `${code} uses ${currencyDecimals(code)} decimal places, which this version cannot store exactly.`;
  return null;
}

/** Converts an amount to integer minor units of the currency (francs for XAF, cents for EUR). */
export function toMinor(amount: number | string, code: string): number {
  const d = currencyDecimals(code);
  return Math.round(parseFloat(String(amount)) * 10 ** d);
}

export function fromMinor(minor: number, code: string): string {
  return (minor / 10 ** currencyDecimals(code)).toFixed(currencyDecimals(code));
}

/** Refuses amounts with more decimal places than the currency has (e.g. 1500.50 XAF). */
export function assertAmountFitsCurrency(field: string, amount: number | null | undefined, code: string): void {
  if (amount === null || amount === undefined) return;
  const d = currencyDecimals(code);
  const scaled = amount * 10 ** d;
  if (Math.abs(scaled - Math.round(scaled)) > 1e-6) {
    throw new AppError('VALIDATION_FAILED', `${field} has too many decimal places for ${code}`, [
      { field, message: d === 0 ? `${code} amounts are whole numbers (no decimals).` : `${code} amounts have at most ${d} decimal places.` },
    ]);
  }
}
