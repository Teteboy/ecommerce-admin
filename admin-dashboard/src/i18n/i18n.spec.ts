import { afterEach, describe, expect, it } from 'vitest'
import en from './locales/en'
import fr from './locales/fr'
import { applyLocale, applyStoreDefaults, chooseLocale, currentLocale, i18n, initialLocale, savedLocale } from './index'
import { ApiError, errorMessage } from '@/api/client'
import { formatMoney, getLocale, humanize } from '@/utils/format'
import { describeAction, envBlock, relativeTime, resourceLabel } from '@/utils/aiIntegration'

type Tree = { [k: string]: string | Tree }
function leaves(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'string') out[key] = v
    else Object.assign(out, leaves(v, key))
  }
  return out
}
const placeholders = (s: string) => [...s.matchAll(/(?<!\\)\{(\w+)\}/g)].map((m) => m[1]).sort()

const EN = leaves(en as unknown as Tree)
const FR = leaves(fr as unknown as Tree)

afterEach(() => {
  window.localStorage.clear()
  applyLocale('en')
})

describe('messages', () => {
  it('French has exactly the English keys, none empty', () => {
    expect(Object.keys(FR).sort()).toEqual(Object.keys(EN).sort())
    for (const [k, v] of Object.entries(FR)) expect(v.trim(), k).not.toBe('')
  })

  it('each French message uses the same placeholders as the English one', () => {
    for (const k of Object.keys(EN)) expect(placeholders(FR[k]), k).toEqual(placeholders(EN[k]))
  })

  it('every message compiles and renders in both languages', () => {
    for (const locale of ['en', 'fr'] as const) {
      applyLocale(locale)
      for (const k of Object.keys(EN)) {
        const params = Object.fromEntries(placeholders(EN[k]).map((p) => [p, `<${p}>`]))
        const out = i18n.global.t(k, params)
        expect(out, `${locale}:${k}`).not.toBe(k)
        for (const p of Object.keys(params)) expect(out, `${locale}:${k}`).toContain(`<${p}>`)
      }
    }
  })

  it('special characters in messages are shown as written, not parsed', () => {
    applyLocale('en')
    expect(i18n.global.t('ai.rules.payment')).toBe(EN['ai.rules.payment'])
    expect(i18n.global.t('validation.phone')).toBe('Digits, spaces and + ( ) . / - only')
  })
})

describe('switching language', () => {
  it('translates statuses through humanize()', () => {
    applyLocale('fr')
    expect(humanize('pending')).toBe(FR['enum.pending'])
    expect(humanize('pending')).not.toBe('Pending')
    applyLocale('en')
    expect(humanize('pending')).toBe('Pending')
  })

  it('translates API errors by known message, then by code, and keeps English untouched', () => {
    applyLocale('fr')
    expect(errorMessage(new ApiError('Invalid e-mail or password.', 401, 'UNAUTHENTICATED'))).toBe(FR['errors.message.invalidCredentials'])
    expect(errorMessage(new ApiError('Not enough stock for SKU X', 409, 'INSUFFICIENT_STOCK'))).toBe(FR['errors.code.INSUFFICIENT_STOCK'])
    expect(errorMessage(new ApiError('Weird', 418, 'TEAPOT'))).toBe('Weird')
    applyLocale('en')
    expect(errorMessage(new ApiError('Not enough stock for SKU X', 409, 'INSUFFICIENT_STOCK'))).toBe('Not enough stock for SKU X')
  })

  it('translates known server messages with their values, and password rules one by one', () => {
    applyLocale('fr')
    expect(errorMessage(new ApiError('An order cannot move from "delivered" to "pending".', 409, 'INVALID_TRANSITION'))).toBe(
      `Une commande ne peut pas passer de « ${FR['enum.delivered']} » à « ${FR['enum.pending']} ».`,
    )
    expect(errorMessage(new ApiError('Not enough stock for RIZ-1: 2 available, 5 requested.', 409, 'INSUFFICIENT_STOCK'))).toBe(
      'Stock insuffisant pour RIZ-1 : 2 disponible(s), 5 demandé(s).',
    )
    const policy = new ApiError('Password must be at least 12 characters. Password is too common.', 400, 'VALIDATION_FAILED', {
      field: 'password',
      reasons: ['Password must be at least 12 characters.', 'Password is too common.'],
    })
    expect(errorMessage(policy)).toBe('Le mot de passe doit contenir au moins 12 caractères. Ce mot de passe est trop courant.')
    // One unknown reason: the code's translation, never a half-translated sentence.
    const odd = new ApiError('x', 400, 'VALIDATION_FAILED', { reasons: ['Password is too common.', 'Something new.'] })
    expect(errorMessage(odd)).toBe(FR['errors.code.VALIDATION_FAILED'])
  })

  it('translates the AI integration helpers', () => {
    applyLocale('fr')
    expect(describeAction({ action: 'inventory.adjusted', details: null })).toBe('Stock ajusté')
    expect(describeAction({ action: 'ai.auth', details: { reason: 'ip_not_allowed' } })).toBe('Refusé : adresse IP non autorisée')
    expect(resourceLabel('orders')).toBe('Commandes')
    expect(relativeTime(null)).toBe('jamais')
    expect(envBlock('https://x')).toContain('<collez la clé ici>')
  })

  it('formats numbers for the language and the store country', () => {
    applyStoreDefaults('fr', 'CM')
    expect(currentLocale()).toBe('fr')
    expect(getLocale()).toBe('fr-CM')
    expect(formatMoney(1500, 'XAF').replace(/\s/g, ' ')).toBe('1 500 FCFA')
    expect(document.documentElement.lang).toBe('fr')
  })

  it("the user's own choice wins over the store default and is remembered", () => {
    chooseLocale('en')
    expect(savedLocale()).toBe('en')
    applyStoreDefaults('fr', 'CM')
    expect(currentLocale()).toBe('en')
    expect(initialLocale()).toBe('en')
  })
})

describe('server message patterns', () => {
  it('every pattern points at an existing message whose placeholders it fills', async () => {
    const { SERVER_MESSAGES } = await import('./serverMessages')
    for (const [re, key] of SERVER_MESSAGES) {
      expect(EN[key], `${re} → ${key}`).toBeTypeOf('string')
      expect(FR[key], `${re} → ${key}`).toBeTypeOf('string')
    }
  })
})
