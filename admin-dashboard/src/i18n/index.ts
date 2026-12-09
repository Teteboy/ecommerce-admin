/**
 * Dashboard languages (Stage 7b): English and French.
 *
 * Which language is shown, in order:
 *   1. the user's own choice (language menu), remembered in this browser;
 *   2. otherwise the store's default language (Settings → Currency & region), applied once the
 *      store settings are loaded;
 *   3. before sign-in, the browser's language if it is French, otherwise English.
 * The same choice drives Vuetify's own texts and the formatting of numbers, money and dates.
 *
 * Messages are typed: `fr` must have exactly the keys of `en`, so a missing translation fails the
 * type check (npm run build).
 */
import { createI18n } from 'vue-i18n'
import en from './locales/en'
import fr from './locales/fr'
import { vuetify } from '@/plugins/vuetify'
import { humanize, setEnumTranslator, setFormatLocale } from '@/utils/format'
import { matchServerMessage } from './serverMessages'
import { ApiError, setErrorTranslator } from '@/api/client'
import { setAiTranslator } from '@/utils/aiIntegration'

export const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'Français' },
] as const
export type AppLocale = (typeof LANGUAGES)[number]['code']

const STORAGE_KEY = 'skz.language'
const isLocale = (v: unknown): v is AppLocale => v === 'en' || v === 'fr'

export const i18n = createI18n({
  legacy: false,
  locale: 'en',
  fallbackLocale: 'en',
  messages: { en, fr },
  missingWarn: import.meta.env.DEV,
  fallbackWarn: false,
})

// API errors: the server's message is English. Elsewhere, a known message is shown from the
// dashboard's translations (password rules one by one), otherwise the error code's translation.
function translateServerMessage(message: string): string | null {
  const known = matchServerMessage(message)
  if (!known) return null
  const params = { ...known.params }
  // Order statuses inside messages are codes; show them as the status labels.
  for (const p of ['from', 'to', 'status'] as const) if (params[p]) params[p] = humanize(params[p])
  return i18n.global.t(known.key, params)
}
setErrorTranslator((e: ApiError) => {
  if (i18n.global.locale.value === 'en') return null
  const reasons = (e.details as { reasons?: unknown } | undefined)?.reasons
  if (Array.isArray(reasons) && reasons.length) {
    const parts = reasons.map((r) => translateServerMessage(String(r)))
    if (parts.every(Boolean)) return parts.join(' ')
  }
  const byMessage = translateServerMessage(e.message)
  if (byMessage) return byMessage
  return i18n.global.te(`errors.code.${e.code}`) ? i18n.global.t(`errors.code.${e.code}`) : null
})

// AI integration helpers (pure functions) take their texts through this translator.
setAiTranslator((key, params) => (i18n.global.te(key) ? i18n.global.t(key, params) : null))
// Status, role and type codes shown through humanize() use the "enum" messages.
setEnumTranslator((code) => (code && i18n.global.te(`enum.${code}`) ? i18n.global.t(`enum.${code}`) : null))

/** The language the user picked in this browser, if any. Browser storage can be unavailable. */
export function savedLocale(): AppLocale | null {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY)
    return isLocale(v) ? v : null
  } catch {
    return null
  }
}

export function initialLocale(): AppLocale {
  const saved = savedLocale()
  if (saved) return saved
  const langs = typeof navigator !== 'undefined' ? [...(navigator.languages ?? []), navigator.language] : []
  return langs.some((l) => l?.toLowerCase().startsWith('fr')) ? 'fr' : 'en'
}

let storeCountry: string | null = null

/** Switches every part of the interface to `locale`. */
export function applyLocale(locale: AppLocale): void {
  i18n.global.locale.value = locale
  vuetify.locale.current.value = locale
  setFormatLocale(locale, storeCountry)
  if (typeof document !== 'undefined') document.documentElement.lang = locale
}

/** The user's explicit choice: applied and remembered. */
export function chooseLocale(locale: AppLocale): void {
  applyLocale(locale)
  try {
    window.localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    // Not remembered (private mode or storage blocked); the choice still applies now.
  }
}

/** Store defaults, once loaded: the default language unless the user chose one, and the country for formatting. */
export function applyStoreDefaults(language: string | null | undefined, country: string | null | undefined): void {
  storeCountry = country || null
  const user = savedLocale()
  applyLocale(user ?? (isLocale(language) ? language : (i18n.global.locale.value as AppLocale)))
}

export const currentLocale = (): AppLocale => i18n.global.locale.value as AppLocale
