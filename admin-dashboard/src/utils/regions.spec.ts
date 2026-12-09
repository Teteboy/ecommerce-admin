import { describe, expect, it } from 'vitest'
import { COUNTRY_CODES, countryOptions, currencyDecimals, currencyOptions, priceStep } from './regions'

describe('regions', () => {
  it('has all 249 ISO country codes with localised names', () => {
    expect(COUNTRY_CODES).toHaveLength(249)
    expect(countryOptions('fr').find((o) => o.value === 'CM')?.title).toBe('Cameroun (CM)')
    expect(countryOptions('en').find((o) => o.value === 'CM')?.title).toBe('Cameroon (CM)')
  })
  it('offers African currencies first and never the 3-decimal ones the server refuses', () => {
    const values = currencyOptions('en').map((o) => o.value)
    expect(values.slice(0, 2)).toEqual(['XAF', 'XOF'])
    expect(values).not.toContain('KWD')
    expect(values).toContain('JPY')
  })
  it('uses the currency decimals for price inputs', () => {
    expect(currencyDecimals('XAF')).toBe(0)
    expect(priceStep('XAF')).toBe(1)
    expect(priceStep('EUR')).toBe(0.01)
  })
})
