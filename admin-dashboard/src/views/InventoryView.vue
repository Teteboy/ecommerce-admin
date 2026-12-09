<template>
  <div>
    <PageHeader :title="t('inventory.title')" :subtitle="t('inventory.subtitle')">
      <v-btn variant="outlined" prepend-icon="mdi-download" :loading="exporting" @click="exportCsv">{{ t('inventory.exportCsv') }}</v-btn>
    </PageHeader>

    <v-row class="mb-2">
      <v-col cols="6" md="3"><StatTile :label="t('inventory.activeProducts')" :value="formatNumber(stats.active_products)" /></v-col>
      <v-col cols="6" md="3">
        <StatTile :label="t('inventory.lowStock')" :value="formatNumber(stats.low_stock_products)" :tone="stats.low_stock_products ? 'warn' : 'ok'" clickable :caption="t('inventory.showThese')" @select="setStatus('low_stock')" />
      </v-col>
      <v-col cols="6" md="3">
        <StatTile :label="t('inventory.outOfStock')" :value="formatNumber(stats.out_of_stock_products)" :tone="stats.out_of_stock_products ? 'danger' : 'ok'" clickable :caption="t('inventory.showThese')" @select="setStatus('out_of_stock')" />
      </v-col>
      <v-col cols="6" md="3">
        <StatTile :label="t('inventory.stockValue')" :value="business.money(stats.stock_value_at_cost)">
          <template v-if="stats.products_without_cost">{{ t('inventory.withoutCost', { n: formatNumber(stats.products_without_cost) }) }}</template>
          <template v-else>{{ t('inventory.allHaveCost') }}</template>
        </StatTile>
      </v-col>
    </v-row>

    <v-row class="mb-2">
      <v-col cols="12" md="6">
        <v-text-field v-model="search" :label="t('inventory.search')" prepend-inner-icon="mdi-magnify" clearable @update:model-value="debouncedReload" />
      </v-col>
      <v-col cols="12" md="3">
        <v-select v-model="stockStatus" :items="statusOptions" :label="t('inventory.stockStatus')" clearable @update:model-value="reload" />
      </v-col>
    </v-row>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>

    <v-card class="dashboard-card">
      <v-card-text>
        <v-data-table-server
          v-model:items-per-page="limit"
          v-model:page="page"
          :headers="headers"
          :items="items"
          :items-length="total"
          :loading="isLoading"
          density="compact"
          class="transparent-table"
          @update:options="load"
        >
          <template #item.name="{ item }">
            <div class="font-weight-medium">{{ item.name }}</div>
            <div class="text-caption text-medium-emphasis">{{ item.sku }}</div>
          </template>
          <template #item.stock_quantity="{ item }">
            <v-chip :color="STOCK_COLORS[item.stock_status]" size="small" variant="flat">{{ item.stock_quantity }}</v-chip>
          </template>
          <template #item.stock_status="{ item }">{{ humanize(item.stock_status) }}</template>
          <template #item.actions="{ item }">
            <v-menu>
              <template #activator="{ props }">
                <v-btn icon size="small" variant="text" v-bind="props" :aria-label="t('inventory.actions')"><v-icon>mdi-dots-vertical</v-icon></v-btn>
              </template>
              <v-list density="compact">
                <v-list-item prepend-icon="mdi-plus-minus"   :title="t('inventory.adjust')" @click="openAdjust(item)" />
                <v-list-item prepend-icon="mdi-bell-alert" :title="t('inventory.setAlert')" @click="openReorder(item)" />
                <v-list-item prepend-icon="mdi-history" :title="t('inventory.history')" @click="openHistory(item)" />
                <v-list-item prepend-icon="mdi-pencil" :title="t('inventory.editProduct')" :to="`/products/${item.id}/edit`" />
              </v-list>
            </v-menu>
          </template>
        </v-data-table-server>
      </v-card-text>
    </v-card>

    <v-dialog v-model="adjustDialog" max-width="480">
      <v-card>
        <v-card-title class="text-h6">{{ t('inventory.adjustTitle', { name: target?.name ?? '' }) }}</v-card-title>
        <v-card-text>
          <p class="mb-4 text-body-2">{{ t('inventory.current', { n: target?.stock_quantity ?? 0 }) }}</p>
          <v-form v-model="adjustValid">
            <v-btn-toggle v-model="adjust.type" mandatory divided variant="outlined" class="mb-4">
              <v-btn value="add">{{ t('inventory.add') }}</v-btn>
              <v-btn value="remove">{{ t('inventory.remove') }}</v-btn>
              <v-btn value="set">{{ t('inventory.setTo') }}</v-btn>
            </v-btn-toggle>
            <v-text-field
              v-model.number="adjust.quantity"
              :label="t('inventory.quantity')"
              type="number"
              min="0"
              step="1"
              :rules="[(v: number) => (Number.isInteger(v) && v >= (adjust.type === 'set' ? 0 : 1)) || t('inventory.wholeNumber'), (v: number) => adjust.type !== 'remove' || v <= (target?.stock_quantity ?? 0) || t('inventory.moreThanStock')]"
            />
            <v-text-field v-model="adjust.reason" :label="t('inventory.reason')" :placeholder="t('inventory.reasonPlaceholder')" counter="500" />
            <p class="text-body-2">{{ t('inventory.newStock', { n: previewStock }) }}</p>
          </v-form>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="adjustDialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :disabled="!adjustValid" :loading="saving" @click="confirmAdjust">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="reorderDialog" max-width="420">
      <v-card>
        <v-card-title class="text-h6">{{ t('inventory.alertTitle', { name: target?.name ?? '' }) }}</v-card-title>
        <v-card-text>
          <v-text-field v-model.number="reorderPoint" :label="t('inventory.alertAt')" type="number" min="0" step="1" :rules="[(v: number) => (Number.isInteger(v) && v >= 0) || t('validation.wholeNumber')]" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="reorderDialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="confirmReorder">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="historyDialog" max-width="820">
      <v-card>
        <v-card-title class="text-h6">{{ t('inventory.historyTitle', { name: target?.name ?? '' }) }}</v-card-title>
        <v-card-text>
          <v-data-table :headers="historyHeaders" :items="history" :loading="historyLoading" density="compact" :items-per-page="10">
            <template #item.quantity="{ item }">
              <span :class="item.quantity > 0 ? 'text-success' : 'text-error'">{{ item.quantity > 0 ? '+' : '' }}{{ item.quantity }}</span>
              <v-tooltip v-if="item.ledger_version === 1" :text="t('inventory.ledgerV1')">
                <template #activator="{ props }"><v-icon v-bind="props" size="14" class="ml-1">mdi-information-outline</v-icon></template>
              </v-tooltip>
            </template>
            <template #item.transaction_type="{ item }">{{ humanize(item.transaction_type) }}</template>
            <template #item.created_at="{ item }">{{ business.date(item.created_at, true) }}</template>
          </v-data-table>
        </v-card-text>
        <v-card-actions><v-spacer /><v-btn variant="text" @click="historyDialog = false">{{ t('common.close') }}</v-btn></v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import StatTile from '@/components/StatTile.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useToast } from 'vue-toastification'
import { api, errorMessage } from '@/api/client'
import type { InventoryItem, Pagination } from '@/api/types'
import { useBusinessStore } from '@/stores/business'
import { useNotificationStore } from '@/stores/notifications'
import { formatNumber, humanize } from '@/utils/format'

const toast = useToast()
const business = useBusinessStore()
const notifications = useNotificationStore()

const STOCK_COLORS: Record<string, string> = { in_stock: 'success', low_stock: 'warning', out_of_stock: 'error' }
const statusOptions = computed(() => ['in_stock', 'low_stock', 'out_of_stock'].map((s) => ({ title: humanize(s), value: s })))

const items = ref<InventoryItem[]>([])
const total = ref(0)
const page = ref(1)
const limit = ref(25)
const search = ref('')
const stockStatus = ref<string | null>(null)
const stats = reactive({ active_products: 0, low_stock_products: 0, out_of_stock_products: 0, stock_value_at_cost: 0, products_without_cost: 0 })
const isLoading = ref(false)
const loadError = ref('')
const saving = ref(false)
const exporting = ref(false)

const headers = computed(() => [
  { title: t('table.product'), key: 'name', sortable: false },
  { title: t('table.stock'), key: 'stock_quantity', sortable: false },
  { title: t('table.alertAt'), key: 'low_stock_threshold', sortable: false },
  { title: t('table.status'), key: 'stock_status', sortable: false },
  { title: '', key: 'actions', sortable: false, width: '56px' },
])

const params = () => ({ search: search.value || undefined, stockStatus: stockStatus.value })

async function load() {
  isLoading.value = true
  loadError.value = ''
  try {
    const data = await api.get<{ stats: typeof stats; inventory: InventoryItem[]; pagination: Pagination }>('/inventory', {
      page: page.value,
      limit: limit.value,
      ...params(),
    })
    items.value = data.inventory
    total.value = data.pagination.total
    Object.assign(stats, data.stats)
  } catch (e) {
    loadError.value = errorMessage(e, t('inventory.loadFailed'))
  } finally {
    isLoading.value = false
  }
}
function reload() {
  page.value = 1
  load()
}
function setStatus(s: string) {
  stockStatus.value = s
  reload()
}
let timer: ReturnType<typeof setTimeout> | undefined
function debouncedReload() {
  clearTimeout(timer)
  timer = setTimeout(reload, 300)
}

const target = ref<InventoryItem | null>(null)

// Adjust
const adjustDialog = ref(false)
const adjustValid = ref(false)
const adjust = reactive({ type: 'add' as 'add' | 'remove' | 'set', quantity: 1, reason: '' })
const previewStock = computed(() => {
  const cur = target.value?.stock_quantity ?? 0
  const q = Number(adjust.quantity) || 0
  return adjust.type === 'add' ? cur + q : adjust.type === 'remove' ? cur - q : q
})
function openAdjust(i: InventoryItem) {
  target.value = i
  Object.assign(adjust, { type: 'add', quantity: 1, reason: '' })
  adjustDialog.value = true
}
async function confirmAdjust() {
  if (!target.value) return
  saving.value = true
  try {
    const res = await api.post<{ newStock: number }>('/inventory/adjust', {
      productId: target.value.id,
      type: adjust.type,
      quantity: Number(adjust.quantity),
      ...(adjust.reason.trim() ? { reason: adjust.reason.trim() } : {}),
    })
    toast.success(t('inventory.stockNow', { n: res.data.newStock }))
    adjustDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}

// Reorder point
const reorderDialog = ref(false)
const reorderPoint = ref(0)
function openReorder(i: InventoryItem) {
  target.value = i
  reorderPoint.value = i.low_stock_threshold
  reorderDialog.value = true
}
async function confirmReorder() {
  if (!target.value) return
  saving.value = true
  try {
    await api.post('/inventory/reorder-point', { productId: target.value.id, reorderPoint: Number(reorderPoint.value) })
    toast.success(t('inventory.alertUpdated'))
    reorderDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}

// History
const historyDialog = ref(false)
const history = ref<any[]>([])
const historyLoading = ref(false)
const historyHeaders = computed(() => [
  { title: t('table.date'), key: 'created_at' },
  { title: t('table.type'), key: 'transaction_type' },
  { title: t('table.change'), key: 'quantity' },
  { title: t('table.balance'), key: 'balance_after' },
  { title: t('table.reason'), key: 'reason' },
  { title: t('table.by'), key: 'created_by_name' },
])
async function openHistory(i: InventoryItem) {
  target.value = i
  history.value = []
  historyDialog.value = true
  historyLoading.value = true
  try {
    history.value = await api.get<any[]>('/inventory/transactions', { productId: i.id, limit: 200 })
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    historyLoading.value = false
  }
}

// Export: fetches every page of the current filter and builds a CSV in the browser.
async function exportCsv() {
  exporting.value = true
  try {
    const rows: InventoryItem[] = []
    for (let p = 1; ; p++) {
      const data = await api.get<{ inventory: InventoryItem[]; pagination: Pagination }>('/inventory', { page: p, limit: 100, ...params() })
      rows.push(...data.inventory)
      if (p >= data.pagination.pages) break
    }
    const esc = (v: unknown) => {
      const s = String(v ?? '')
      // Prevent spreadsheet formula injection and quote every field.
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
      return `"${safe.replace(/"/g, '""')}"`
    }
    const header = ['sku', 'name', 'stock', 'alertAt', 'status', 'price', 'costPrice', 'active'].map((k) => t(`csv.${k}`))
    const lines = rows.map((r) => [r.sku, r.name, r.stock_quantity, r.low_stock_threshold, r.stock_status, r.price, r.cost_price ?? '', r.is_active].map(esc).join(','))
    const blob = new Blob([[header.map(esc).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `inventory-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  } catch (e) {
    toast.error(errorMessage(e, t('inventory.exportFailed')))
  } finally {
    exporting.value = false
  }
}

const unsubscribe = notifications.subscribe((event) => {
  if ((event.startsWith('product:') || event === 'inventory:low-stock') && !isLoading.value) load()
})
onMounted(() => business.load().catch(() => undefined))
onBeforeUnmount(() => {
  unsubscribe()
  clearTimeout(timer)
})
</script>
