<template>
  <div>
    <v-row class="mb-6">
      <v-col cols="12">
        <div class="d-flex align-center justify-space-between flex-wrap ga-2">
          <div>
            <h1 class="text-h4 font-weight-bold mb-2">Inventory</h1>
            <p class="text-body-1 text-medium-emphasis">Stock levels, adjustments and history</p>
          </div>
          <v-btn variant="outlined" prepend-icon="mdi-download" :loading="exporting" @click="exportCsv">Export CSV</v-btn>
        </div>
      </v-col>
    </v-row>

    <v-row class="mb-6">
      <v-col cols="6" md="3">
        <v-card class="dashboard-card stats-gradient-primary pa-6" elevation="0">
          <div class="text-h4 font-weight-bold text-white mb-1">{{ stats.active_products }}</div>
          <div class="text-caption text-white opacity-8">Active products</div>
        </v-card>
      </v-col>
      <v-col cols="6" md="3">
        <v-card class="dashboard-card stats-gradient-warning pa-6" elevation="0" @click="setStatus('low_stock')">
          <div class="text-h4 font-weight-bold text-white mb-1">{{ stats.low_stock_products }}</div>
          <div class="text-caption text-white opacity-8">Low stock</div>
        </v-card>
      </v-col>
      <v-col cols="6" md="3">
        <v-card class="dashboard-card stats-gradient-info pa-6" elevation="0" @click="setStatus('out_of_stock')">
          <div class="text-h4 font-weight-bold text-white mb-1">{{ stats.out_of_stock_products }}</div>
          <div class="text-caption text-white opacity-8">Out of stock</div>
        </v-card>
      </v-col>
      <v-col cols="6" md="3">
        <v-card class="dashboard-card stats-gradient-success pa-6" elevation="0">
          <div class="text-h5 font-weight-bold text-white mb-1">{{ business.money(stats.stock_value_at_cost) }}</div>
          <div class="text-caption text-white opacity-8">
            Stock value at cost<span v-if="stats.products_without_cost"> ({{ stats.products_without_cost }} without cost price)</span>
          </div>
        </v-card>
      </v-col>
    </v-row>

    <v-row class="mb-2">
      <v-col cols="12" md="6">
        <v-text-field v-model="search" label="Search name or SKU" prepend-inner-icon="mdi-magnify" clearable @update:model-value="debouncedReload" />
      </v-col>
      <v-col cols="12" md="3">
        <v-select v-model="stockStatus" :items="statusOptions" label="Stock status" clearable @update:model-value="reload" />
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
                <v-btn icon size="small" variant="text" v-bind="props" aria-label="Inventory actions"><v-icon>mdi-dots-vertical</v-icon></v-btn>
              </template>
              <v-list density="compact">
                <v-list-item prepend-icon="mdi-plus-minus" title="Adjust stock" @click="openAdjust(item)" />
                <v-list-item prepend-icon="mdi-bell-alert" title="Set low-stock alert" @click="openReorder(item)" />
                <v-list-item prepend-icon="mdi-history" title="Stock history" @click="openHistory(item)" />
                <v-list-item prepend-icon="mdi-pencil" title="Edit product" :to="`/products/${item.id}/edit`" />
              </v-list>
            </v-menu>
          </template>
        </v-data-table-server>
      </v-card-text>
    </v-card>

    <v-dialog v-model="adjustDialog" max-width="480">
      <v-card>
        <v-card-title class="text-h6">Adjust stock · {{ target?.name }}</v-card-title>
        <v-card-text>
          <p class="mb-4 text-body-2">Current stock: <strong>{{ target?.stock_quantity }}</strong></p>
          <v-form v-model="adjustValid">
            <v-btn-toggle v-model="adjust.type" mandatory divided variant="outlined" class="mb-4">
              <v-btn value="add">Add</v-btn>
              <v-btn value="remove">Remove</v-btn>
              <v-btn value="set">Set to</v-btn>
            </v-btn-toggle>
            <v-text-field
              v-model.number="adjust.quantity"
              label="Quantity"
              type="number"
              min="0"
              step="1"
              :rules="[(v: number) => (Number.isInteger(v) && v >= (adjust.type === 'set' ? 0 : 1)) || 'Enter a whole number', (v: number) => adjust.type !== 'remove' || v <= (target?.stock_quantity ?? 0) || 'More than in stock']"
            />
            <v-text-field v-model="adjust.reason" label="Reason" placeholder="e.g. Delivery from supplier, damaged goods, stock count" counter="500" />
            <p class="text-body-2">New stock will be <strong>{{ previewStock }}</strong>.</p>
          </v-form>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="adjustDialog = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :disabled="!adjustValid" :loading="saving" @click="confirmAdjust">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="reorderDialog" max-width="420">
      <v-card>
        <v-card-title class="text-h6">Low-stock alert · {{ target?.name }}</v-card-title>
        <v-card-text>
          <v-text-field v-model.number="reorderPoint" label="Alert when stock is at or below" type="number" min="0" step="1" :rules="[(v: number) => (Number.isInteger(v) && v >= 0) || 'Whole number, 0 or more']" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="reorderDialog = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="confirmReorder">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="historyDialog" max-width="820">
      <v-card>
        <v-card-title class="text-h6">Stock history · {{ target?.name }}</v-card-title>
        <v-card-text>
          <v-data-table :headers="historyHeaders" :items="history" :loading="historyLoading" density="compact" :items-per-page="10">
            <template #item.quantity="{ item }">
              <span :class="item.quantity > 0 ? 'text-success' : 'text-error'">{{ item.quantity > 0 ? '+' : '' }}{{ item.quantity }}</span>
              <v-tooltip v-if="item.ledger_version === 1" text="Recorded before the inventory ledger was introduced; may be an absolute value.">
                <template #activator="{ props }"><v-icon v-bind="props" size="14" class="ml-1">mdi-information-outline</v-icon></template>
              </v-tooltip>
            </template>
            <template #item.transaction_type="{ item }">{{ humanize(item.transaction_type) }}</template>
            <template #item.created_at="{ item }">{{ business.date(item.created_at, true) }}</template>
          </v-data-table>
        </v-card-text>
        <v-card-actions><v-spacer /><v-btn variant="text" @click="historyDialog = false">Close</v-btn></v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useToast } from 'vue-toastification'
import { api, errorMessage } from '@/api/client'
import type { InventoryItem, Pagination } from '@/api/types'
import { useBusinessStore } from '@/stores/business'
import { useNotificationStore } from '@/stores/notifications'
import { humanize } from '@/utils/format'

const toast = useToast()
const business = useBusinessStore()
const notifications = useNotificationStore()

const STOCK_COLORS: Record<string, string> = { in_stock: 'success', low_stock: 'warning', out_of_stock: 'error' }
const statusOptions = ['in_stock', 'low_stock', 'out_of_stock'].map((s) => ({ title: humanize(s), value: s }))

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

const headers = [
  { title: 'Product', key: 'name', sortable: false },
  { title: 'Stock', key: 'stock_quantity', sortable: false },
  { title: 'Alert at', key: 'low_stock_threshold', sortable: false },
  { title: 'Status', key: 'stock_status', sortable: false },
  { title: '', key: 'actions', sortable: false, width: '56px' },
]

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
    loadError.value = errorMessage(e, 'Could not load inventory')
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
    toast.success(`Stock is now ${res.data.newStock}`)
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
    toast.success('Low-stock alert updated')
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
const historyHeaders = [
  { title: 'Date', key: 'created_at' },
  { title: 'Type', key: 'transaction_type' },
  { title: 'Change', key: 'quantity' },
  { title: 'Balance', key: 'balance_after' },
  { title: 'Reason', key: 'reason' },
  { title: 'By', key: 'created_by_name' },
]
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
    const header = ['SKU', 'Name', 'Stock', 'Alert at', 'Status', 'Price', 'Cost price', 'Active']
    const lines = rows.map((r) => [r.sku, r.name, r.stock_quantity, r.low_stock_threshold, r.stock_status, r.price, r.cost_price ?? '', r.is_active].map(esc).join(','))
    const blob = new Blob([[header.map(esc).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `inventory-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  } catch (e) {
    toast.error(errorMessage(e, 'Export failed'))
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

<style scoped>
.transparent-table :deep(.v-data-table__td),
.transparent-table :deep(.v-data-table__th) {
  border-bottom: 1px solid rgba(148, 163, 184, 0.2) !important;
}

.transparent-table :deep(.v-data-table__tbody tr:hover) {
  background: rgba(59, 130, 246, 0.05) !important;
}
</style>