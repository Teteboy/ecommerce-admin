import { describe, expect, it } from 'vitest'
import { formatMoney, formatPercent, humanize, lastNDays, toNumber } from './format'

describe('formatMoney', () => {
  it('uses the given currency instead of a hard-coded symbol', () => {
    expect(formatMoney('1234.5', 'EUR', 'fr-FR')).toMatch(/1\s?234,50\s?€/)
    expect(formatMoney(1234.5, 'USD', 'en-US')).toBe('$1,234.50')
  })
  it('shows XAF without decimals', () => {
    expect(formatMoney('15000', 'XAF', 'fr-CM')).toMatch(/15\s?000/)
    expect(formatMoney('15000', 'XAF', 'fr-CM')).not.toMatch(/,00/)
  })
  it('accepts decimal strings from PostgreSQL and bad input safely', () => {
    expect(toNumber('9.99')).toBe(9.99)
    expect(toNumber(null)).toBe(0)
    expect(toNumber('abc')).toBe(0)
    expect(formatMoney('12', 'NOT', 'en')).toContain('12')
  })
})

describe('helpers', () => {
  it('formats growth and leaves unknown growth empty', () => {
    expect(formatPercent(12.34)).toBe('+12.3%')
    expect(formatPercent(-5)).toBe('-5.0%')
    expect(formatPercent(null)).toBe('—')
  })
  it('humanizes enum values', () => expect(humanize('partially_refunded')).toBe('Partially refunded'))
  it('computes inclusive day ranges', () => {
    const r = lastNDays(1)
    expect(r.startDate).toBe(r.endDate)
  })
})
