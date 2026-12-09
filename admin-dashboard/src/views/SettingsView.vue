<template>
  <div>
    <PageHeader title="Settings" subtitle="Store configuration. Changes apply to every user.">
      <v-btn color="primary" prepend-icon="mdi-content-save" :loading="isSaving" :disabled="!settings || !formValid" @click="save">Save changes</v-btn>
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
                :title="section.title"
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
              <h2 class="skz-card-title">Store</h2>
              <p class="skz-card-subtitle">Shown in the dashboard, and to AI agents connected to the store.</p>
            </v-card-title>
            <v-card-text>
              <v-row>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.siteName" label="Store name *" :rules="[required, max(100)]" /></v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="settings.general.legalName" label="Legal name" hint="Registered company name, if different" persistent-hint :rules="[max(200)]" />
                </v-col>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.contactEmail" label="Contact e-mail" type="email" :rules="[optionalEmail]" /></v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="settings.general.contactPhone" label="Contact phone" placeholder="+237 6 99 00 00 00" :rules="[optionalPhone]" />
                </v-col>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.siteUrl" label="Store website" placeholder="https://www.example.com" :rules="[optionalUrl]" /></v-col>
                <v-col cols="12"><v-textarea v-model="settings.general.siteDescription" label="Description" rows="2" auto-grow counter="500" :rules="[max(500)]" /></v-col>
              </v-row>
              <h3 class="skz-subheading">Address</h3>
              <v-row>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.address.line1" label="Address line 1" :rules="[max(200)]" /></v-col>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.address.line2" label="Address line 2" :rules="[max(200)]" /></v-col>
                <v-col cols="12" md="4"><v-text-field v-model="settings.general.address.city" label="City" :rules="[max(100)]" /></v-col>
                <v-col cols="12" md="4"><v-text-field v-model="settings.general.address.region" label="Region / state" :rules="[max(100)]" /></v-col>
                <v-col cols="12" md="4"><v-text-field v-model="settings.general.address.postalCode" label="Postal code" :rules="[max(20)]" /></v-col>
                <v-col cols="12" md="6">
                  <v-autocomplete v-model="settings.general.country" :items="countries" item-title="title" item-value="value" label="Country" clearable @click:clear="settings!.general.country = ''" />
                </v-col>
              </v-row>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'store'" class="dashboard-card pa-3">
            <v-card-title><h2 class="skz-card-title">Currency, time zone and language</h2></v-card-title>
            <v-card-text>
              <v-row>
                <v-col cols="12" md="5">
                  <v-autocomplete v-model="settings.general.currency" :items="currencies" item-title="title" item-value="value" label="Store currency *" :rules="[required]" />
                </v-col>
                <v-col cols="12" md="4">
                  <v-autocomplete v-model="settings.general.timezone" :items="timezones" label="Time zone *" hint="Used for dates and daily figures" persistent-hint />
                </v-col>
                <v-col cols="12" md="3">
                  <v-select v-model="settings.general.language" :items="languages" label="Default language" />
                </v-col>
              </v-row>
              <p class="text-body-2 text-medium-emphasis mt-2 mb-0">
                {{ settings.general.currency }} amounts have {{ decimalsText(settings.general.currency) }}. Example: {{ business.money(1234567.891, settings.general.currency) }}.
              </p>
              <v-alert v-if="currencyChanged" type="warning" variant="tonal" density="compact" class="mt-4">
                Changing the currency does not convert anything. Existing orders keep their own currency, and product prices keep their numbers
                but are read as {{ settings.general.currency }} from now on. Check your prices after saving.
              </v-alert>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'tax'" class="dashboard-card pa-3">
            <v-card-title>
              <h2 class="skz-card-title">Tax</h2>
              <p class="skz-card-subtitle">How tax is calculated on orders created in the dashboard. Check the rules that apply to your business with an accountant.</p>
            </v-card-title>
            <v-card-text>
              <v-radio-group v-model="settings.tax.mode" class="mb-2" hide-details>
                <v-radio value="none">
                  <template #label><span><strong>No tax</strong>. Orders are charged the product prices only.</span></template>
                </v-radio>
                <v-radio value="exclusive">
                  <template #label><span><strong>Prices exclude tax</strong>. Tax is added to the order total.</span></template>
                </v-radio>
                <v-radio value="inclusive">
                  <template #label><span><strong>Prices include tax</strong>. The tax part is shown; the total does not change.</span></template>
                </v-radio>
              </v-radio-group>

              <template v-if="settings.tax.mode !== 'none' || settings.tax.rates.length">
                <v-text-field v-model="settings.tax.label" label="Tax name on orders *" placeholder="VAT, TVA, Sales tax" :rules="[required, max(30)]" class="mt-4" style="max-width: 320px" />
                <h3 class="skz-subheading">Rates</h3>
                <v-table density="comfortable" class="skz-rates mb-2">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th style="width: 160px">Rate (%)</th>
                      <th style="width: 110px">Default</th>
                      <th style="width: 56px"></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(r, i) in settings.tax.rates" :key="i">
                      <td><v-text-field v-model="r.name" density="compact" hide-details="auto" :rules="[required, max(50)]" aria-label="Rate name" /></td>
                      <td>
                        <v-text-field v-model.number="r.rate" type="number" min="0" max="100" step="0.001" density="compact" hide-details="auto" :rules="[percent]" aria-label="Rate in percent" />
                      </td>
                      <td><v-radio-group v-model="defaultRate" hide-details density="compact"><v-radio :value="i" aria-label="Default rate" /></v-radio-group></td>
                      <td><v-btn icon variant="text" size="small" aria-label="Remove rate" @click="removeRate(i)"><v-icon size="18">mdi-delete-outline</v-icon></v-btn></td>
                    </tr>
                    <tr v-if="!settings.tax.rates.length">
                      <td colspan="4" class="text-medium-emphasis">No rates yet.</td>
                    </tr>
                  </tbody>
                </v-table>
                <v-btn variant="text" prepend-icon="mdi-plus" @click="addRate">Add a rate</v-btn>
                <p class="text-body-2 text-medium-emphasis mt-2 mb-0">New orders use the default rate. Orders already created keep the rate they were created with.</p>
              </template>
              <v-alert v-if="taxExample" type="info" variant="tonal" density="compact" class="mt-4">{{ taxExample }}</v-alert>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'inventory'" class="dashboard-card pa-3">
            <v-card-title><h2 class="skz-card-title">Inventory</h2></v-card-title>
            <v-card-text>
              <v-text-field
                v-model.number="settings.inventory.defaultLowStockThreshold"
                label="Default low-stock alert"
                type="number"
                min="0"
                step="1"
                hint="Suggested for new products; each product can override it"
                persistent-hint
                style="max-width: 320px"
              />
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'notifications'" class="dashboard-card pa-3">
            <v-card-title><h2 class="skz-card-title">Notifications</h2></v-card-title>
            <v-card-text>
              <p class="text-body-2 mb-4">In-dashboard notifications for signed-in staff. E-mail notifications are not available in this version.</p>
              <v-switch v-model="settings.notifications.orderNotifications" color="primary" label="New and updated orders" hide-details />
              <v-switch v-model="settings.notifications.lowStockAlerts" color="primary" label="Low-stock alerts" hide-details />
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'security'" class="dashboard-card pa-3">
            <v-card-title><h2 class="skz-card-title">Security</h2></v-card-title>
            <v-card-text>
              <p class="text-body-2 mb-4">These rules are enforced by the server and set in its configuration file, not here.</p>
              <v-list density="compact">
                <v-list-item prepend-icon="mdi-form-textbox-password" title="Passwords" subtitle="At least 12 characters, common passwords refused, hashed with bcrypt" />
                <v-list-item prepend-icon="mdi-timer-sand" title="Sessions" subtitle="Expire after the period set in JWT_EXPIRES_IN; ended on sign-out and on password change" />
                <v-list-item prepend-icon="mdi-shield-lock" title="Sign-in protection" subtitle="Repeated failed attempts are rate-limited per account and per address (LOGIN_RATE_LIMIT_MAX)" />
                <v-list-item prepend-icon="mdi-file-document-outline" title="Audit log" subtitle="Sign-ins, user, product, order, stock and settings changes are recorded" />
              </v-list>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'system'" class="dashboard-card pa-3">
            <v-card-title><h2 class="skz-card-title">System</h2></v-card-title>
            <v-card-text>
              <v-row>
                <v-col cols="12" md="6">
                  <v-list density="compact">
                    <v-list-item title="Application version" :subtitle="system?.version" />
                    <v-list-item title="Node.js" :subtitle="system?.nodeVersion" />
                    <v-list-item title="Uptime" :subtitle="system ? `${Math.round(system.uptimeSeconds / 3600)} h` : ''" />
                    <v-list-item title="Database size" :subtitle="database?.database.size" />
                  </v-list>
                </v-col>
                <v-col cols="12" md="6">
                  <h3 class="text-subtitle-2 font-weight-bold mb-2">Database migrations</h3>
                  <div v-for="m in system?.migrations ?? []" :key="m.version" class="text-body-2">
                    {{ m.name }} <span class="text-medium-emphasis">· {{ business.date(m.applied_at) }}</span>
                  </div>
                </v-col>
              </v-row>
              <v-alert type="info" variant="tonal" density="compact" class="mt-4">
                Backups are made on the server with <code>scripts/backup.sh</code>, not from the dashboard.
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
import { LOCALE } from '@/utils/format'

type Settings = StoreSettings

const toast = useToast()
const business = useBusinessStore()

const sections = [
  { key: 'general', title: 'Store', icon: 'mdi-store' },
  { key: 'store', title: 'Currency & region', icon: 'mdi-earth' },
  { key: 'tax', title: 'Tax', icon: 'mdi-percent-outline' },
  { key: 'inventory', title: 'Inventory', icon: 'mdi-warehouse' },
  { key: 'notifications', title: 'Notifications', icon: 'mdi-bell' },
  { key: 'security', title: 'Security', icon: 'mdi-shield-check' },
  { key: 'system', title: 'System', icon: 'mdi-server' },
]
const active = ref('general')
const settings = ref<Settings | null>(null)
const system = ref<any>(null)
const database = ref<any>(null)
const isSaving = ref(false)
const formValid = ref(true)
const loadError = ref('')
const fieldErrors = ref<{ field: string; message: string }[]>([])

const currencies = currencyOptions(LOCALE)
const countries = countryOptions(LOCALE)
const timezones = timeZones()
const languages = [
  { title: 'English', value: 'en' },
  { title: 'Français', value: 'fr' },
]
const savedCurrency = ref('')
const currencyChanged = computed(() => !!settings.value && !!savedCurrency.value && settings.value.general.currency !== savedCurrency.value)
const decimalsText = (code: string) => {
  const d = currencyDecimals(code)
  return d === 0 ? 'no decimals' : `${d} decimal places`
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
  if (s.tax.mode === 'none' || !rate) return `Example: a ${business.money(price, cur)} order is charged ${business.money(price, cur)}.`
  if (s.tax.mode === 'exclusive') {
    const tax = round((price * rate) / 100)
    return `Example: a ${business.money(price, cur)} order gets ${business.money(tax, cur)} ${s.tax.label} added, for ${business.money(price + tax, cur)}.`
  }
  const tax = round(price - price / (1 + rate / 100))
  return `Example: a ${business.money(price, cur)} order includes ${business.money(tax, cur)} ${s.tax.label}; the customer pays ${business.money(price, cur)}.`
})

const required = (v: string) => !!v?.trim() || 'Required'
const max = (n: number) => (v: string) => !v || v.length <= n || `At most ${n} characters`
const optionalEmail = (v: string) => !v || /.+@.+\..+/.test(v) || 'Enter a valid e-mail'
const optionalUrl = (v: string) => !v || /^https?:\/\/.+/.test(v) || 'Start with https://'
const optionalPhone = (v: string) => !v || /^[+0-9 ()./-]{6,40}$/.test(v) || 'Digits, spaces and + ( ) . / - only'
const percent = (v: number) => (typeof v === 'number' && v >= 0 && v <= 100) || '0 to 100'

async function load() {
  try {
    settings.value = await api.get<Settings>('/settings')
    savedCurrency.value = settings.value.general.currency
    const [sys, db] = await Promise.all([api.get<any>('/settings/system'), api.get<any>('/settings/database')])
    system.value = sys
    database.value = db
  } catch (e) {
    loadError.value = errorMessage(e, 'Could not load settings')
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
    toast.success('Settings saved')
  } catch (e) {
    if (e instanceof ApiError && Array.isArray(e.details)) fieldErrors.value = e.details as any
    toast.error(errorMessage(e, 'Could not save settings'))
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
