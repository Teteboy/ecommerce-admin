<template>
  <div>
    <PageHeader :title="t('orders.title')" :subtitle="t('orders.subtitle')">
      <v-btn color="primary" prepend-icon="mdi-plus" @click="openCreate">{{ t('orders.new') }}</v-btn>
    </PageHeader>

    <v-row class="mb-2">
      <v-col cols="12" md="4">
        <v-text-field v-model="filters.search" :label="t('orders.search')" prepend-inner-icon="mdi-magnify" clearable @update:model-value="debouncedReload" />
      </v-col>
      <v-col cols="6" md="2">
        <v-select v-model="filters.status" :items="statusOptions" :label="t('orders.status')" clearable @update:model-value="reload" />
      </v-col>
      <v-col cols="6" md="2">
        <v-select v-model="filters.paymentStatus" :items="paymentOptions" :label="t('orders.payment')" clearable @update:model-value="reload" />
      </v-col>
      <v-col cols="6" md="2">
        <v-text-field v-model="filters.dateFrom" :label="t('orders.from')" type="date" @update:model-value="reload" />
      </v-col>
      <v-col cols="6" md="2">
        <v-text-field v-model="filters.dateTo" :label="t('orders.to')" type="date" @update:model-value="reload" />
      </v-col>
    </v-row>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>

    <v-card class="dashboard-card">
      <v-card-text>
        <v-data-table-server
          v-model:items-per-page="limit"
          v-model:page="page"
          v-model:sort-by="sortBy"
          :headers="headers"
          :items="orders"
          :items-length="total"
          :loading="isLoading"
          density="compact"
          class="transparent-table"
          @update:options="load"
        >
          <template #item.order_number="{ item }">
            <router-link :to="`/orders/${item.id}`" class="font-weight-medium text-primary text-decoration-none">{{ item.order_number }}</router-link>
          </template>
          <template #item.customer="{ item }">
            <div v-if="item.customer">
              <div class="font-weight-medium">{{ fullName(item.customer.firstName, item.customer.lastName, item.customer.email) }}</div>
              <div class="text-caption text-medium-emphasis">{{ item.customer.email }}</div>
            </div>
            <span v-else class="text-medium-emphasis">{{ t('orders.noCustomer') }}</span>
          </template>
          <template #item.status="{ item }">
            <v-chip :color="STATUS_COLORS[item.status]" size="small" variant="flat">{{ humanize(item.status) }}</v-chip>
          </template>
          <template #item.payment_status="{ item }">
            <v-chip :color="STATUS_COLORS[item.payment_status]" size="small" variant="tonal">{{ humanize(item.payment_status) }}</v-chip>
          </template>
          <template #item.total="{ item }">
            <span class="font-weight-medium">{{ business.money(item.total, item.currency) }}</span>
          </template>
          <template #item.created_at="{ item }">{{ business.date(item.created_at, true) }}</template>
          <template #item.actions="{ item }">
            <v-menu>
              <template #activator="{ props }">
                <v-btn icon size="small" variant="text" v-bind="props" :aria-label="t('orders.actions')"><v-icon>mdi-dots-vertical</v-icon></v-btn>
              </template>
              <v-list density="compact">
                <v-list-item prepend-icon="mdi-eye" :title="t('orders.viewDetails')" :to="`/orders/${item.id}`" />
                <v-divider v-if="ORDER_TRANSITIONS[item.status].length" />
                <v-list-subheader v-if="ORDER_TRANSITIONS[item.status].length">{{ t('orders.changeStatusTo') }}</v-list-subheader>
                <v-list-item v-for="s in ORDER_TRANSITIONS[item.status]" :key="s" :title="humanize(s)" @click="askStatus(item, s)" />
              </v-list>
            </v-menu>
          </template>
        </v-data-table-server>
      </v-card-text>
    </v-card>

    <!-- Status confirmation -->
    <v-dialog v-model="statusDialog" max-width="440">
      <v-card>
        <v-card-title class="text-h6">{{ t('orders.changeStatusTitle') }}</v-card-title>
        <v-card-text>
          <p class="mb-4">
            {{ t('orders.changeStatusText', { number: statusTarget?.order_number ?? '', from: humanize(statusTarget?.status || ''), to: humanize(newStatus) }) }}
          </p>
          <v-alert v-if="newStatus === 'cancelled'" type="warning" variant="tonal" density="compact" class="mb-4">
            {{ t('orders.cancelWarning') }}
          </v-alert>
          <v-textarea v-model="statusNote" :label="t('orders.noteOptional')" rows="2" counter="1000" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="statusDialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="confirmStatus">{{ t('orders.confirm') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Manual order -->
    <v-dialog v-model="createDialog" max-width="720">
      <v-card>
        <v-card-title class="text-h6">{{ t('orders.new') }}</v-card-title>
        <v-card-text>
          <v-alert type="info" variant="tonal" density="compact" class="mb-4">
            {{ t('orders.createInfo') }}
            {{ taxNote }}
          </v-alert>
          <v-form v-model="createValid">
            <v-row>
              <v-col cols="12" md="6"><v-text-field v-model="draft.customerEmail" :label="t('orders.customerEmail')" type="email" :rules="[optionalEmail]" /></v-col>
              <v-col cols="6" md="3"><v-text-field v-model="draft.customerFirstName" :label="t('orders.firstName')" /></v-col>
              <v-col cols="6" md="3"><v-text-field v-model="draft.customerLastName" :label="t('orders.lastName')" /></v-col>
            </v-row>
            <div v-for="(line, i) in draft.items" :key="i" class="d-flex ga-2 align-start">
              <v-autocomplete
                v-model="line.product"
                :items="productOptions"
                item-title="label"
                return-object
                :label="t('orders.product')"
                class="flex-grow-1"
                :loading="searchingProducts"
                no-filter
                :rules="[(v: unknown) => !!v || t('orders.chooseProduct')]"
                @update:search="searchProducts"
              />
              <v-text-field v-model.number="line.quantity" :label="t('orders.qty')" type="number" min="1" style="max-width: 110px" :rules="[(v: number) => (Number.isInteger(v) && v > 0) || t('orders.qtyRule')]" />
              <v-btn icon variant="text" class="mt-2" :disabled="draft.items.length === 1" :aria-label="t('orders.removeLine')" @click="draft.items.splice(i, 1)"><v-icon>mdi-close</v-icon></v-btn>
            </div>
            <v-btn variant="text" prepend-icon="mdi-plus" @click="draft.items.push({ product: null, quantity: 1 })">{{ t('orders.addLine') }}</v-btn>
            <v-textarea v-model="draft.notes" :label="t('orders.notes')" rows="2" counter="1000" class="mt-4" />
          </v-form>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="createDialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :disabled="!createValid" :loading="saving" @click="createOrder">{{ t('orders.create') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from 'vue-toastification'
import { api, errorMessage } from '@/api/client'
import { ORDER_TRANSITIONS, type OrderStatus, type OrderSummary, type Pagination, type Product } from '@/api/types'
import { useBusinessStore } from '@/stores/business'
import { useNotificationStore } from '@/stores/notifications'
import { fullName, humanize, STATUS_COLORS } from '@/utils/format'

const toast = useToast()
const router = useRouter()
const business = useBusinessStore()
const taxNote = computed(() => {
  const b = business.settings
  if (!b || b.taxMode === 'none' || !b.defaultTaxRate) return t('orders.taxNone')
  if (b.taxMode === 'exclusive') return t('orders.taxExclusive', { label: b.taxLabel, rate: b.defaultTaxRate })
  return t('orders.taxInclusive', { label: b.taxLabel, rate: b.defaultTaxRate })
})
const notifications = useNotificationStore()

const orders = ref<OrderSummary[]>([])
const total = ref(0)
const page = ref(1)
const limit = ref(20)
const sortBy = ref<{ key: string; order: 'asc' | 'desc' }[]>([{ key: 'created_at', order: 'desc' }])
const filters = reactive({ search: '', status: null as string | null, paymentStatus: null as string | null, dateFrom: '', dateTo: '' })
const isLoading = ref(false)
const loadError = ref('')
const saving = ref(false)

const statusOptions = computed(() => Object.keys(ORDER_TRANSITIONS).map((s) => ({ title: humanize(s), value: s })))
const paymentOptions = computed(() => ['pending', 'paid', 'failed', 'refunded', 'partially_refunded'].map((s) => ({ title: humanize(s), value: s })))

const headers = computed(() => [
  { title: t('table.order'), key: 'order_number' },
  { title: t('table.customer'), key: 'customer', sortable: false },
  { title: t('table.status'), key: 'status', sortable: false },
  { title: t('table.payment'), key: 'payment_status', sortable: false },
  { title: t('table.items'), key: 'item_count', sortable: false },
  { title: t('table.total'), key: 'total' },
  { title: t('table.date'), key: 'created_at' },
  { title: '', key: 'actions', sortable: false, width: '56px' },
])

async function load() {
  isLoading.value = true
  loadError.value = ''
  try {
    const s = sortBy.value[0]
    const data = await api.get<{ orders: OrderSummary[]; pagination: Pagination }>('/orders', {
      page: page.value,
      limit: limit.value,
      search: filters.search || undefined,
      status: filters.status,
      paymentStatus: filters.paymentStatus,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      sortBy: s?.key,
      sortOrder: s?.order,
    })
    orders.value = data.orders
    total.value = data.pagination.total
  } catch (e) {
    loadError.value = errorMessage(e, t('orders.loadFailed'))
  } finally {
    isLoading.value = false
  }
}

function reload() {
  page.value = 1
  load()
}
let timer: ReturnType<typeof setTimeout> | undefined
function debouncedReload() {
  clearTimeout(timer)
  timer = setTimeout(reload, 300)
}

// Status change
const statusDialog = ref(false)
const statusTarget = ref<OrderSummary | null>(null)
const newStatus = ref<OrderStatus>('pending')
const statusNote = ref('')

function askStatus(o: OrderSummary, s: OrderStatus) {
  statusTarget.value = o
  newStatus.value = s
  statusNote.value = ''
  statusDialog.value = true
}

async function confirmStatus() {
  if (!statusTarget.value) return
  saving.value = true
  try {
    await api.put(`/orders/${statusTarget.value.id}/status`, {
      status: newStatus.value,
      expectedCurrentStatus: statusTarget.value.status,
      ...(statusNote.value.trim() ? { notes: statusNote.value.trim() } : {}),
    })
    toast.success(t('orders.statusChanged', { number: statusTarget.value.order_number, status: humanize(newStatus.value) }))
    statusDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}

// Manual order
interface Line { product: { id: string; label: string } | null; quantity: number }
const createDialog = ref(false)
const createValid = ref(false)
const draft = reactive({ customerEmail: '', customerFirstName: '', customerLastName: '', notes: '', items: [] as Line[] })
const productOptions = ref<{ id: string; label: string }[]>([])
const searchingProducts = ref(false)
const optionalEmail = (v: string) => !v || /.+@.+\..+/.test(v) || t('validation.email')

function openCreate() {
  Object.assign(draft, { customerEmail: '', customerFirstName: '', customerLastName: '', notes: '', items: [{ product: null, quantity: 1 }] })
  createDialog.value = true
  searchProducts('')
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
function searchProducts(term: string) {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(async () => {
    searchingProducts.value = true
    try {
      const data = await api.get<{ products: Product[] }>('/products', { search: term || undefined, status: 'active', limit: 20, sortBy: 'name', sortOrder: 'asc' })
      productOptions.value = data.products.map((p) => ({
        id: p.id,
        label: t('orders.productOption', { name: p.name, sku: p.sku, price: business.money(p.price), stock: p.stock_quantity }),
      }))
    } finally {
      searchingProducts.value = false
    }
  }, 250)
}

async function createOrder() {
  saving.value = true
  try {
    const res = await api.post<{ orderId: string; orderNumber: string }>('/orders', {
      ...(draft.customerEmail ? { customerEmail: draft.customerEmail.trim() } : {}),
      ...(draft.customerFirstName ? { customerFirstName: draft.customerFirstName.trim() } : {}),
      ...(draft.customerLastName ? { customerLastName: draft.customerLastName.trim() } : {}),
      ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
      items: draft.items.filter((l) => l.product).map((l) => ({ productId: l.product!.id, quantity: Number(l.quantity) })),
    })
    toast.success(t('orders.created', { number: res.data.orderNumber }))
    createDialog.value = false
    router.push(`/orders/${res.data.orderId}`)
  } catch (e) {
    toast.error(errorMessage(e, t('orders.createFailed')))
  } finally {
    saving.value = false
  }
}

const unsubscribe = notifications.subscribe((event) => {
  if (event.startsWith('order:') && !isLoading.value) load()
})
onMounted(() => business.load().catch(() => undefined))
onBeforeUnmount(() => {
  unsubscribe()
  clearTimeout(timer)
  clearTimeout(searchTimer)
})
</script>
