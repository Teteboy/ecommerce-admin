<template>
  <div>
    <PageHeader :title="t('settings.title')" :subtitle="t('settings.subtitle')">
      <v-btn color="primary" prepend-icon="mdi-content-save" :loading="isSaving" :disabled="!settings || !formValid" @click="save">{{ t('common.saveChanges') }}</v-btn>
    </PageHeader>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>
    <v-alert v-if="fieldErrors.length" type="error" variant="tonal" class="mb-4">
      <div v-for="f in fieldErrors" :key="f.field">{{ f.field }}: {{ f.message }}</div>
    </v-alert>

    <v-row v-if="settings">
      <v-col cols="12" md="3">
        <v-card class="dashboard-card">
          <v-card-text class="pa-0">
            <v-list density="compact">
              <v-list-item
                v-for="section in sections"
                :key="section.key"
                :active="active === section.key"
                color="primary"
                rounded="lg"
                class="settings-nav-item"
                :prepend-icon="section.icon"
                :title="t(`settings.nav.${section.key}`)"
                @click="active = section.key"
              />
            </v-list>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" md="9">
        <v-form v-model="formValid">
          <v-card v-show="active === 'general'" class="dashboard-card pa-3">
            <v-card-title>
              <h2 class="skz-card-title">{{ t('settings.store.title') }}</h2>
              <p class="skz-card-subtitle">{{ t('settings.store.subtitle') }}</p>
            </v-card-title>
            <v-card-text>
              <v-row>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.siteName" :label="t('settings.store.name')" :rules="[required, max(100)]" /></v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="settings.general.legalName" :label="t('settings.store.legalName')" :hint="t('settings.store.legalNameHint')" persistent-hint :rules="[max(200)]" />
                </v-col>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.contactEmail" :label="t('settings.store.contactEmail')" type="email" :rules="[optionalEmail]" /></v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="settings.general.contactPhone" :label="t('settings.store.contactPhone')" placeholder="+237 6 99 00 00 00" :rules="[optionalPhone]" />
                </v-col>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.siteUrl" :label="t('settings.store.website')" placeholder="https://www.example.com" :rules="[optionalUrl]" /></v-col>
                <v-col cols="12"><v-textarea v-model="settings.general.siteDescription" :label="t('settings.store.description')" rows="2" auto-grow counter="500" :rules="[max(500)]" /></v-col>
              </v-row>
              <h3 class="skz-subheading">{{ t('settings.store.address') }}</h3>
              <v-row>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.address.line1" :label="t('settings.store.address1')" :rules="[max(200)]" /></v-col>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.address.line2" :label="t('settings.store.address2')" :rules="[max(200)]" /></v-col>
                <v-col cols="12" md="4"><v-text-field v-model="settings.general.address.city" :label="t('settings.store.city')" :rules="[max(100)]" /></v-col>
                <v-col cols="12" md="4"><v-text-field v-model="settings.general.address.region" :label="t('settings.store.region')" :rules="[max(100)]" /></v-col>
                <v-col cols="12" md="4"><v-text-field v-model="settings.general.address.postalCode" :label="t('settings.store.postalCode')" :rules="[max(20)]" /></v-col>
                <v-col cols="12" md="6">
                  <v-autocomplete v-model="settings.general.country" :items="countries" item-title="title" item-value="value" :label="t('settings.store.country')" clearable @click:clear="settings!.general.country = ''" />
                </v-col>
              </v-row>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'store'" class="dashboard-card pa-3">
            <v-card-title><h2 class="skz-card-title">{{ t('settings.region.title') }}</h2></v-card-title>
            <v-card-text>
              <v-row>
                <v-col cols="12" md="5">
                  <v-autocomplete v-model="settings.general.currency" :items="currencies" item-title="title" item-value="value" :label="t('settings.region.currency')" :rules="[required]" />
                </v-col>
                <v-col cols="12" md="4">
                  <v-autocomplete v-model="settings.general.timezone" :items="timezones" :label="t('settings.region.timezone')" :hint="t('settings.region.timezoneHint')" persistent-hint />
                </v-col>
                <v-col cols="12" md="3">
                  <v-select v-model="settings.general.language" :items="languages" :label="t('settings.region.language')" />
                </v-col>
              </v-row>
              <p class="text-body-2 text-medium-emphasis mt-2 mb-0">
                {{ decimalsText(settings.general.currency) }}
              </p>
              <v-alert v-if="currencyChanged" type="warning" variant="tonal" density="compact" class="mt-4">
                {{ t('settings.region.currencyWarning', { currency: settings.general.currency }) }}
              </v-alert>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'tax'" class="dashboard-card pa-3">
            <v-card-title>
              <h2 class="skz-card-title">{{ t('settings.tax.title') }}</h2>
              <p class="skz-card-subtitle">{{ t('settings.tax.subtitle') }}</p>
            </v-card-title>
            <v-card-text>
              <v-radio-group v-model="settings.tax.mode" class="mb-2" hide-details>
                <v-radio value="none">
                  <template #label><span><strong>{{ t('settings.tax.none') }}</strong>. {{ t('settings.tax.noneText') }}</span></template>
                </v-radio>
                <v-radio value="exclusive">
                  <template #label><span><strong>{{ t('settings.tax.exclusive') }}</strong>. {{ t('settings.tax.exclusiveText') }}</span></template>
                </v-radio>
                <v-radio value="inclusive">
                  <template #label><span><strong>{{ t('settings.tax.inclusive') }}</strong>. {{ t('settings.tax.inclusiveText') }}</span></template>
                </v-radio>
              </v-radio-group>

              <template v-if="settings.tax.mode !== 'none' || settings.tax.rates.length">
                <v-text-field v-model="settings.tax.label" :label="t('settings.tax.label')" :placeholder="t('settings.tax.labelPlaceholder')" :rules="[required, max(30)]" class="mt-4" style="max-width: 320px" />
                <h3 class="skz-subheading">{{ t('settings.tax.rates') }}</h3>
                <v-table density="comfortable" class="skz-rates mb-2">
                  <thead>
                    <tr>
                      <th>{{ t('settings.tax.rateName') }}</th>
                      <th style="width: 160px">{{ t('settings.tax.rate') }}</th>
                      <th style="width: 110px">{{ t('settings.tax.default') }}</th>
                      <th style="width: 56px"></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(r, i) in settings.tax.rates" :key="i">
                      <td><v-text-field v-model="r.name" density="compact" hide-details="auto" :rules="[required, max(50)]" :aria-label="t('settings.tax.rateNameAria')" /></td>
                      <td>
                        <v-text-field v-model.number="r.rate" type="number" min="0" max="100" step="0.001" density="compact" hide-details="auto" :rules="[percent]" :aria-label="t('settings.tax.rateAria')" />
                      </td>
                      <td><v-radio-group v-model="defaultRate" hide-details density="compact"><v-radio :value="i" :aria-label="t('settings.tax.defaultAria')" /></v-radio-group></td>
                      <td><v-btn icon variant="text" size="small" :aria-label="t('settings.tax.removeAria')" @click="removeRate(i)"><v-icon size="18">mdi-delete-outline</v-icon></v-btn></td>
                    </tr>
                    <tr v-if="!settings.tax.rates.length">
                      <td colspan="4" class="text-medium-emphasis">{{ t('settings.tax.noRates') }}</td>
                    </tr>
                  </tbody>
                </v-table>
                <v-btn variant="text" prepend-icon="mdi-plus" @click="addRate">{{ t('settings.tax.addRate') }}</v-btn>
                <p class="text-body-2 text-medium-emphasis mt-2 mb-0">{{ t('settings.tax.defaultNote') }}</p>
              </template>
              <v-alert v-if="taxExample" type="info" variant="tonal" density="compact" class="mt-4">{{ taxExample }}</v-alert>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'inventory'" class="dashboard-card pa-3">
            <v-card-title><h2 class="skz-card-title">{{ t('settings.inventory.title') }}</h2></v-card-title>
            <v-card-text>
              <v-text-field
                v-model.number="settings.inventory.defaultLowStockThreshold"
                :label="t('settings.inventory.threshold')"
                type="number"
                min="0"
                step="1"
                :hint="t('settings.inventory.thresholdHint')"
                persistent-hint
                style="max-width: 320px"
              />
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'notifications'" class="dashboard-card pa-3">
            <v-card-title><h2 class="skz-card-title">{{ t('settings.notifications.title') }}</h2></v-card-title>
            <v-card-text>
              <p class="text-body-2 mb-4">{{ t('settings.notifications.text') }}</p>
              <v-switch v-model="settings.notifications.orderNotifications" color="primary" :label="t('settings.notifications.orders')" hide-details />
              <v-switch v-model="settings.notifications.lowStockAlerts" color="primary" :label="t('settings.notifications.lowStock')" hide-details />
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'security'" class="dashboard-card pa-3">
            <v-card-title><h2 class="skz-card-title">{{ t('settings.security.title') }}</h2></v-card-title>
            <v-card-text>
              <p class="text-body-2 mb-4">{{ t('settings.security.text') }}</p>
              <v-list density="compact">
                <v-list-item prepend-icon="mdi-form-textbox-password" :title="t('settings.security.passwords')" :subtitle="t('settings.security.passwordsText')" />
                <v-list-item prepend-icon="mdi-timer-sand" :title="t('settings.security.sessions')" :subtitle="t('settings.security.sessionsText')" />
                <v-list-item prepend-icon="mdi-shield-lock" :title="t('settings.security.signIn')" :subtitle="t('settings.security.signInText')" />
                <v-list-item prepend-icon="mdi-file-document-outline" :title="t('settings.security.audit')" :subtitle="t('settings.security.auditText')" />
              </v-list>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'system'" class="dashboard-card pa-3">
            <v-card-title><h2 class="skz-card-title">{{ t('settings.system.title') }}</h2></v-card-title>
            <v-card-text>
              <v-row>
                <v-col cols="12" md="6">
                  <v-list density="compact">
                    <v-list-item :title="t('settings.system.version')" :subtitle="system?.version" />
                    <v-list-item title="Node.js" :subtitle="system?.nodeVersion" />
                    <v-list-item :title="t('settings.system.uptime')" :subtitle="system ? `${Math.round(system.uptimeSeconds / 3600)} h` : ''" />
                    <v-list-item :title="t('settings.system.dbSize')" :subtitle="database?.database.size" />
                  </v-list>
                </v-col>
                <v-col cols="12" md="6">
                  <h3 class="text-subtitle-2 font-weight-bold mb-2">{{ t('settings.system.migrations') }}</h3>
                  <div v-for="m in system?.migrations ?? []" :key="m.version" class="text-body-2">
                    {{ m.name }} <span class="text-medium-emphasis">· {{ business.date(m.applied_at) }}</span>
                  </div>
                </v-col>
              </v-row>
              <v-alert type="info" variant="tonal" density="compact" class="mt-4">
                <i18n-t keypath="settings.system.backups" tag="span"><template #script><code>scripts/backup.sh</code></template></i18n-t>
              </v-alert>
            </v-card-text>
          </v-card>
        </v-form>
      </v-col>
    </v-row>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import { computed, onMounted, ref } from 'vue'
import { useToast } from 'vue-toastification'
import { api, ApiError, errorMessage } from '@/api/client'
import { useBusinessStore } from '@/stores/business'
import type { StoreSettings } from '@/api/types'
import { countryOptions, currencyDecimals, currencyOptions, timeZones } from '@/utils/regions'
import { getLocale } from '@/utils/format'
import { useI18n } from 'vue-i18n'
import { LANGUAGES } from '@/i18n'

const { t } = useI18n()

type Settings = StoreSettings

const toast = useToast()
const business = useBusinessStore()

const sections = [
  { key: 'general', icon: 'mdi-store' },
  { key: 'store', icon: 'mdi-earth' },
  { key: 'tax', icon: 'mdi-percent-outline' },
  { key: 'inventory', icon: 'mdi-warehouse' },
  { key: 'notifications', icon: 'mdi-bell' },
  { key: 'security', icon: 'mdi-shield-check' },
  { key: 'system', icon: 'mdi-server' },
]
const active = ref('general')
const settings = ref<Settings | null>(null)
const system = ref<any>(null)
const database = ref<any>(null)
const isSaving = ref(false)
const formValid = ref(true)
const loadError = ref('')
const fieldErrors = ref<{ field: string; message: string }[]>([])

const currencies = computed(() => currencyOptions(getLocale()))
const countries = computed(() => countryOptions(getLocale()))
const timezones = timeZones()
const languages = LANGUAGES.map((l) => ({ title: l.label, value: l.code }))
const savedCurrency = ref('')
const currencyChanged = computed(() => !!settings.value && !!savedCurrency.value && settings.value.general.currency !== savedCurrency.value)
const decimalsText = (code: string) => {
  const d = currencyDecimals(code)
  const example = business.money(1234567.891, code)
  return d === 0 ? t('settings.region.exampleWhole', { currency: code, example }) : t('settings.region.exampleDecimals', { currency: code, n: d, example })
}

// The default rate is edited as one radio group across the rows.
const defaultRate = computed({
  get: () => settings.value?.tax.rates.findIndex((r) => r.isDefault) ?? -1,
  set: (i: number) => settings.value?.tax.rates.forEach((r, j) => (r.isDefault = j === i)),
})
function addRate() {
  const rates = settings.value!.tax.rates
  rates.push({ name: '', rate: 0, isDefault: rates.length === 0 })
}
function removeRate(i: number) {
  const rates = settings.value!.tax.rates
  const wasDefault = rates[i].isDefault
  rates.splice(i, 1)
  if (wasDefault && rates.length) rates[0].isDefault = true
}

/** A worked example of the chosen tax mode, using the store currency. */
const taxExample = computed(() => {
  const s = settings.value
  if (!s) return ''
  const rate = s.tax.rates.find((r) => r.isDefault)?.rate ?? 0
  const price = 10000
  const cur = s.general.currency
  const d = currencyDecimals(cur)
  const round = (n: number) => Math.round(n * 10 ** d) / 10 ** d
  const p = business.money(price, cur)
  if (s.tax.mode === 'none' || !rate) return t('settings.tax.exampleNone', { price: p })
  if (s.tax.mode === 'exclusive') {
    const tax = round((price * rate) / 100)
    return t('settings.tax.exampleExclusive', { price: p, tax: business.money(tax, cur), label: s.tax.label, total: business.money(price + tax, cur) })
  }
  const tax = round(price - price / (1 + rate / 100))
  return t('settings.tax.exampleInclusive', { price: p, tax: business.money(tax, cur), label: s.tax.label })
})

const required = (v: string) => !!v?.trim() || t('validation.required')
const max = (n: number) => (v: string) => !v || v.length <= n || t('validation.max', { n })
const optionalEmail = (v: string) => !v || /.+@.+\..+/.test(v) || t('validation.email')
const optionalUrl = (v: string) => !v || /^https?:\/\/.+/.test(v) || t('validation.url')
const optionalPhone = (v: string) => !v || /^[+0-9 ()./-]{6,40}$/.test(v) || t('validation.phone')
const percent = (v: number) => (typeof v === 'number' && v >= 0 && v <= 100) || t('validation.percent')

async function load() {
  try {
    settings.value = await api.get<Settings>('/settings')
    savedCurrency.value = settings.value.general.currency
    const [sys, db] = await Promise.all([api.get<any>('/settings/system'), api.get<any>('/settings/database')])
    system.value = sys
    database.value = db
  } catch (e) {
    loadError.value = errorMessage(e, t('settings.loadFailed'))
  }
}

async function save() {
  if (!settings.value) return
  isSaving.value = true
  fieldErrors.value = []
  try {
    const res = await api.put<Settings>('/settings', settings.value)
    settings.value = res.data
    savedCurrency.value = res.data.general.currency
    await business.load(true)
    toast.success(t('settings.saved'))
  } catch (e) {
    if (e instanceof ApiError && Array.isArray(e.details)) fieldErrors.value = e.details as any
    toast.error(errorMessage(e, t('settings.saveFailed')))
  } finally {
    isSaving.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.settings-nav-item {
  border-radius: 8px;
  margin: 2px 8px;
}
.skz-subheading {
  margin: 20px 0 8px;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--skz-ink);
}
.skz-rates td {
  vertical-align: top;
  padding-top: 8px !important;
  padding-bottom: 8px !important;
}
.settings-nav-item--active {
  background: rgba(0, 102, 184, 0.08);
  color: var(--skz-action);
  font-weight: 600;
}
</style>
