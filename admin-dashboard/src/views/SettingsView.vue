<template>
  <div>
    <v-row class="mb-6">
      <v-col cols="12">
        <div class="d-flex align-center justify-space-between flex-wrap ga-2">
          <div>
            <h1 class="text-h4 font-weight-bold mb-2">Settings</h1>
            <p class="text-body-1 text-medium-emphasis">Store configuration. Changes apply to every user.</p>
          </div>
          <v-btn color="primary" prepend-icon="mdi-content-save" :loading="isSaving" :disabled="!settings || !formValid" @click="save">Save changes</v-btn>
        </div>
      </v-col>
    </v-row>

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
          <v-card v-show="active === 'general'" class="dashboard-card pa-6">
            <v-card-title><h2 class="text-h6 font-weight-bold">General</h2></v-card-title>
            <v-card-text>
              <v-row>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.siteName" label="Store name *" :rules="[required, max(100)]" /></v-col>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.siteUrl" label="Store website" placeholder="https://www.example.com" :rules="[optionalUrl]" /></v-col>
                <v-col cols="12" md="6"><v-text-field v-model="settings.general.contactEmail" label="Contact e-mail" type="email" :rules="[optionalEmail]" /></v-col>
                <v-col cols="12"><v-textarea v-model="settings.general.siteDescription" label="Description" rows="3" counter="500" :rules="[max(500)]" /></v-col>
              </v-row>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'store'" class="dashboard-card pa-6">
            <v-card-title><h2 class="text-h6 font-weight-bold">Currency, time zone and language</h2></v-card-title>
            <v-card-text>
              <v-alert type="warning" variant="tonal" density="compact" class="mb-6">
                Existing orders keep the currency they were created in; amounts are never converted. Analytics show one currency at a time.
              </v-alert>
              <v-row>
                <v-col cols="12" md="4">
                  <v-combobox
                    v-model="settings.general.currency"
                    :items="currencies"
                    label="Store currency *"
                    hint="ISO 4217 code, e.g. XAF, EUR, USD"
                    persistent-hint
                    :rules="[(v: string) => /^[A-Z]{3}$/.test(v || '') || 'Three capital letters']"
                    @update:model-value="(v: string) => (settings!.general.currency = (v || '').toUpperCase())"
                  />
                </v-col>
                <v-col cols="12" md="5">
                  <v-autocomplete v-model="settings.general.timezone" :items="timezones" label="Time zone *" hint="Used for dates and daily analytics" persistent-hint />
                </v-col>
                <v-col cols="12" md="3">
                  <v-select v-model="settings.general.language" :items="languages" label="Default language" />
                </v-col>
              </v-row>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'orders'" class="dashboard-card pa-6">
            <v-card-title><h2 class="text-h6 font-weight-bold">Orders and tax</h2></v-card-title>
            <v-card-text>
              <p class="text-body-2 mb-6">
                The tax rate is added to manually created orders. Use 0 if your prices already include tax or if you are not required to charge it.
                Check the rules that apply to your business with an accountant.
              </p>
              <v-row>
                <v-col cols="12" md="4">
                  <v-text-field v-model.number="settings.orders.defaultTaxRate" label="Tax rate (%)" type="number" min="0" max="100" step="0.01" :rules="[(v: number) => (v >= 0 && v <= 100) || '0 to 100']" />
                </v-col>
                <v-col cols="12" md="4">
                  <v-text-field v-model="settings.orders.taxLabel" label="Tax label" placeholder="VAT, TVA, Sales tax" :rules="[max(30)]" />
                </v-col>
              </v-row>
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'inventory'" class="dashboard-card pa-6">
            <v-card-title><h2 class="text-h6 font-weight-bold">Inventory</h2></v-card-title>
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

          <v-card v-show="active === 'notifications'" class="dashboard-card pa-6">
            <v-card-title><h2 class="text-h6 font-weight-bold">Notifications</h2></v-card-title>
            <v-card-text>
              <p class="text-body-2 mb-4">In-dashboard notifications for signed-in staff. E-mail notifications are not available in this version.</p>
              <v-switch v-model="settings.notifications.orderNotifications" color="primary" label="New and updated orders" hide-details />
              <v-switch v-model="settings.notifications.lowStockAlerts" color="primary" label="Low-stock alerts" hide-details />
            </v-card-text>
          </v-card>

          <v-card v-show="active === 'security'" class="dashboard-card pa-6">
            <v-card-title><h2 class="text-h6 font-weight-bold">Security</h2></v-card-title>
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

          <v-card v-show="active === 'system'" class="dashboard-card pa-6">
            <v-card-title><h2 class="text-h6 font-weight-bold">System</h2></v-card-title>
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
import { onMounted, ref } from 'vue'
import { useToast } from 'vue-toastification'
import { api, ApiError, errorMessage } from '@/api/client'
import { useBusinessStore } from '@/stores/business'

interface Settings {
  general: { siteName: string; siteUrl: string; siteDescription: string; contactEmail: string; timezone: string; language: 'en' | 'fr'; currency: string }
  orders: { defaultTaxRate: number; taxLabel: string }
  inventory: { defaultLowStockThreshold: number }
  notifications: { lowStockAlerts: boolean; orderNotifications: boolean }
}

const toast = useToast()
const business = useBusinessStore()

const sections = [
  { key: 'general', title: 'General', icon: 'mdi-store' },
  { key: 'store', title: 'Currency & region', icon: 'mdi-earth' },
  { key: 'orders', title: 'Orders & tax', icon: 'mdi-receipt' },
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

const currencies = ['XAF', 'XOF', 'EUR', 'USD', 'GBP', 'NGN', 'GHS', 'KES', 'ZAR', 'MAD', 'CAD', 'CHF']
const languages = [
  { title: 'English', value: 'en' },
  { title: 'Français', value: 'fr' },
]
const timezones: string[] = (() => {
  try {
    return (Intl as any).supportedValuesOf('timeZone') as string[]
  } catch {
    return ['UTC', 'Africa/Douala', 'Africa/Lagos', 'Europe/Brussels', 'Europe/Berlin', 'Europe/Paris', 'America/New_York']
  }
})()

const required = (v: string) => !!v?.trim() || 'Required'
const max = (n: number) => (v: string) => !v || v.length <= n || `At most ${n} characters`
const optionalEmail = (v: string) => !v || /.+@.+\..+/.test(v) || 'Enter a valid e-mail'
const optionalUrl = (v: string) => !v || /^https?:\/\/.+/.test(v) || 'Start with https://'

async function load() {
  try {
    settings.value = await api.get<Settings>('/settings')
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
  transition: all 0.3s ease;
  border-radius: 8px;
  margin: 4px 8px;
}

.settings-nav-item:hover {
  background: rgba(59, 130, 246, 0.1);
}

.settings-nav-item--active {
  background: rgba(59, 130, 246, 0.2);
  color: #3b82f6;
  font-weight: 600;
}
</style>