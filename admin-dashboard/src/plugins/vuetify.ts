/**
 * Vuetify instance: SCHEMACKOZO theme, component defaults, and Vuetify's own texts (table paging,
 * "No data available", date pickers…) in English and French, switched together with the dashboard
 * language (see src/i18n).
 */
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { aliases, mdi } from 'vuetify/iconsets/mdi'
import { en, fr } from 'vuetify/locale'
import { BRAND } from '@/brand'

export const vuetify = createVuetify({
  components,
  locale: { locale: 'en', fallback: 'en', messages: { en, fr } },
  directives,
  icons: {
    defaultSet: 'mdi',
    aliases,
    sets: {
      mdi,
    },
  },
  theme: {
    defaultTheme: 'light',
    themes: {
      light: {
        colors: {
          // SCHEMACKOZO brand (see src/brand.ts). Primary is the action blue: the brand electric
          // blue darkened to keep 4.5:1 contrast for white button text.
          primary: '#0066B8',
          secondary: BRAND.colors.deepBlue,
          accent: BRAND.colors.electricBlue,
          'brand-blue': BRAND.colors.electricBlue,
          'brand-deep': BRAND.colors.deepBlue,
          'brand-red': BRAND.colors.red,
          error: BRAND.colors.red,
          info: '#0077C8',
          success: '#1C8A5A',
          warning: '#B26A00',
          background: '#F6F8FB',
          surface: '#FFFFFF',
          'surface-variant': '#EEF1F6',
          'on-surface-variant': '#545B66',
        },
      },
    },
  },
  defaults: {
    VBtn: { variant: 'flat', rounded: 'lg', class: 'skz-btn' },
    VCard: { rounded: 'lg', elevation: 0, border: true },
    VTextField: { variant: 'outlined', rounded: 'lg', density: 'comfortable', color: 'primary' },
    VTextarea: { variant: 'outlined', rounded: 'lg', density: 'comfortable', color: 'primary' },
    VSelect: { variant: 'outlined', rounded: 'lg', density: 'comfortable', color: 'primary' },
    VAutocomplete: { variant: 'outlined', rounded: 'lg', density: 'comfortable', color: 'primary' },
    VChip: { rounded: 'md' },
    VDialog: { maxWidth: 640 },
  },
})
