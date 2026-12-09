/** Store display settings (name, currency, time zone) used for formatting across the dashboard. */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api } from '@/api/client'
import type { BusinessSettings } from '@/api/types'
import { formatDate, formatMoney } from '@/utils/format'
import { applyStoreDefaults } from '@/i18n'

export const useBusinessStore = defineStore('business', () => {
  const settings = ref<BusinessSettings | null>(null)

  async function load(force = false) {
    if (settings.value && !force) return settings.value
    settings.value = await api.get<BusinessSettings>('/settings/business')
    applyStoreDefaults(settings.value.language, settings.value.country)
    return settings.value
  }

  /** Formats an amount; uses the given currency (e.g. the order's own) or the store currency. */
  const money = (amount: unknown, currency?: string | null) => formatMoney(amount, currency || settings.value?.currency)
  const date = (value: string | null | undefined, withTime = false) => formatDate(value, settings.value?.timezone, withTime)

  return { settings, load, money, date }
})
