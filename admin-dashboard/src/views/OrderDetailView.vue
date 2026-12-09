<template>
  <div>
    <PageHeader :title="t('orderDetail.title', { number: order?.order_number ?? '' })" :back="{ to: '/orders', label: t('orderDetail.back') }">
      <template #subtitle>{{ t('orderDetail.placed', { date: business.date(order?.created_at, true) }) }}</template>
      <v-btn variant="outlined" prepend-icon="mdi-printer" :disabled="!order" @click="print">{{ t('orderDetail.print') }}</v-btn>
      <v-menu v-if="order && allowed.length">
        <template #activator="{ props }">
          <v-btn color="primary" prepend-icon="mdi-swap-horizontal" v-bind="props">{{ t('orderDetail.changeStatus') }}</v-btn>
        </template>
        <v-list density="compact">
          <v-list-item v-for="s in allowed" :key="s" :title="humanize(s)" @click="askStatus(s)" />
        </v-list>
      </v-menu>
    </PageHeader>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-6">{{ loadError }}</v-alert>
    <v-skeleton-loader v-if="isLoading && !order" type="article, table" />

    <v-row v-if="order">
      <v-col cols="12" lg="8">
        <v-card class="dashboard-card pa-3 mb-6">
          <v-card-title class="d-flex align-center justify-space-between">
            <h2 class="skz-card-title">{{ t('orderDetail.status') }}</h2>
            <div class="d-flex ga-2">
              <v-chip :color="STATUS_COLORS[order.status]" variant="flat">{{ humanize(order.status) }}</v-chip>
              <v-chip :color="STATUS_COLORS[order.payment_status]" variant="tonal">{{ t('orderDetail.paymentLabel', { status: humanize(order.payment_status) }) }}</v-chip>
            </div>
          </v-card-title>
          <v-card-text>
            <v-timeline density="compact" side="end" truncate-line="both">
              <v-timeline-item v-for="(h, i) in order.status_history" :key="i" :dot-color="STATUS_COLORS[h.toStatus] || 'grey'" size="small">
                <div class="d-flex justify-space-between flex-wrap">
                  <strong>{{ humanize(h.toStatus) }}</strong>
                  <span class="text-caption text-medium-emphasis">{{ business.date(h.at, true) }}</span>
                </div>
                <div v-if="h.note" class="text-body-2 text-medium-emphasis">{{ h.note }}</div>
              </v-timeline-item>
            </v-timeline>
            <p v-if="!order.status_history.length" class="text-medium-emphasis">{{ t('orderDetail.noHistory') }}</p>
          </v-card-text>
        </v-card>

        <v-card class="dashboard-card pa-3 mb-6">
          <v-card-title><h2 class="skz-card-title">{{ t('orderDetail.items') }}</h2></v-card-title>
          <v-card-text>
            <v-data-table :headers="itemHeaders" :items="order.items" density="compact" class="transparent-table" hide-default-footer :items-per-page="-1">
              <template #item.productName="{ item }">
                <div class="font-weight-medium">{{ item.productName }}</div>
                <div class="text-caption text-medium-emphasis">{{ item.sku }}</div>
              </template>
              <template #item.price="{ item }">{{ business.money(item.price, order.currency) }}</template>
              <template #item.total="{ item }"><span class="font-weight-medium">{{ business.money(item.total, order.currency) }}</span></template>
            </v-data-table>
          </v-card-text>
        </v-card>

        <v-card v-if="order.notes" class="dashboard-card pa-3">
          <v-card-title><h2 class="skz-card-title">{{ t('orderDetail.notes') }}</h2></v-card-title>
          <v-card-text class="text-pre-wrap">{{ order.notes }}</v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" lg="4">
        <v-card class="dashboard-card pa-3 mb-6">
          <v-card-title><h2 class="skz-card-title">{{ t('orderDetail.customer') }}</h2></v-card-title>
          <v-card-text>
            <template v-if="order.customer">
              <div class="font-weight-medium mb-1">{{ fullName(order.customer.firstName, order.customer.lastName, '—') }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ order.customer.email }}</div>
              <div v-if="order.customer.phone" class="text-body-2 text-medium-emphasis">{{ order.customer.phone }}</div>
              <div v-if="order.customer.company" class="text-body-2 text-medium-emphasis">{{ order.customer.company }}</div>
            </template>
            <p v-else class="text-medium-emphasis">{{ t('orderDetail.noCustomer') }}</p>

            <template v-for="block in addressBlocks" :key="block.label">
              <v-divider class="my-4" />
              <h3 class="text-subtitle-2 font-weight-bold mb-2">{{ block.label }}</h3>
              <address v-if="block.address" class="text-body-2 font-style-normal">
                {{ fullName(block.address.firstName, block.address.lastName, '') }}<br />
                <template v-if="block.address.company">{{ block.address.company }}<br /></template>
                {{ block.address.addressLine1 }}<br />
                <template v-if="block.address.addressLine2">{{ block.address.addressLine2 }}<br /></template>
                {{ [block.address.postalCode, block.address.city].filter(Boolean).join(' ') }}<template v-if="block.address.state">, {{ block.address.state }}</template><br />
                {{ block.address.country }}
              </address>
              <p v-else class="text-body-2 text-medium-emphasis">{{ t('orderDetail.notProvided') }}</p>
            </template>
          </v-card-text>
        </v-card>

        <v-card class="dashboard-card pa-3">
          <v-card-title><h2 class="skz-card-title">{{ t('orderDetail.summary') }}</h2></v-card-title>
          <v-card-text>
            <div class="d-flex justify-space-between mb-2"><span>{{ t('orderDetail.subtotal') }}</span><span>{{ business.money(order.subtotal, order.currency) }}</span></div>
            <div class="d-flex justify-space-between mb-2"><span>{{ t('orderDetail.shipping') }}</span><span>{{ business.money(order.shipping_amount, order.currency) }}</span></div>
            <div class="d-flex justify-space-between mb-2"><span>{{ t('orderDetail.discount') }}</span><span>− {{ business.money(order.discount_amount, order.currency) }}</span></div>
            <div class="d-flex justify-space-between mb-2">
              <span>{{ taxLine }}</span><span>{{ business.money(order.tax_amount, order.currency) }}</span>
            </div>
            <v-divider class="my-3" />
            <div class="d-flex justify-space-between text-h6 font-weight-bold"><span>{{ t('orderDetail.total') }}</span><span>{{ business.money(order.total, order.currency) }}</span></div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <v-dialog v-model="statusDialog" max-width="440">
      <v-card>
        <v-card-title class="text-h6">{{ t('orders.changeStatusTitle') }}</v-card-title>
        <v-card-text>
          <p class="mb-4">{{ t('orderDetail.moveText', { from: humanize(order?.status || ''), to: humanize(newStatus) }) }}</p>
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
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useToast } from 'vue-toastification'
import { api, errorMessage } from '@/api/client'
import { ORDER_TRANSITIONS, type OrderDetail, type OrderStatus } from '@/api/types'
import { useBusinessStore } from '@/stores/business'
import { useNotificationStore } from '@/stores/notifications'
import { fullName, humanize, STATUS_COLORS } from '@/utils/format'

const route = useRoute()
const toast = useToast()
const business = useBusinessStore()
const notifications = useNotificationStore()

const order = ref<OrderDetail | null>(null)
const taxLine = computed(() => {
  const o = order.value
  const label = business.settings?.taxLabel || t('orderDetail.tax')
  if (!o || o.tax_rate === null || o.tax_rate === undefined) return label
  const rate = Number(o.tax_rate)
  if (!rate) return t('orderDetail.taxNone', { label })
  return t(o.tax_inclusive ? 'orderDetail.taxRateIncluded' : 'orderDetail.taxRate', { label, rate })
})
const isLoading = ref(false)
const loadError = ref('')
const saving = ref(false)
const statusDialog = ref(false)
const newStatus = ref<OrderStatus>('pending')
const statusNote = ref('')

const allowed = computed(() => (order.value ? ORDER_TRANSITIONS[order.value.status] : []))
const addressBlocks = computed(() => [
  { label: t('orderDetail.shippingAddress'), address: order.value?.shipping_address ?? null },
  { label: t('orderDetail.billingAddress'), address: order.value?.billing_address ?? null },
])

const itemHeaders = computed(() => [
  { title: t('table.product'), key: 'productName' },
  { title: t('table.quantity'), key: 'quantity', align: 'end' as const },
  { title: t('table.unitPrice'), key: 'price', align: 'end' as const },
  { title: t('table.total'), key: 'total', align: 'end' as const },
])

async function load() {
  isLoading.value = true
  loadError.value = ''
  try {
    await business.load()
    order.value = await api.get<OrderDetail>(`/orders/${encodeURIComponent(route.params.id as string)}`)
  } catch (e) {
    loadError.value = errorMessage(e, t('orderDetail.loadFailed'))
  } finally {
    isLoading.value = false
  }
}

function askStatus(s: OrderStatus) {
  newStatus.value = s
  statusNote.value = ''
  statusDialog.value = true
}

async function confirmStatus() {
  if (!order.value) return
  saving.value = true
  try {
    await api.put(`/orders/${order.value.id}/status`, {
      status: newStatus.value,
      expectedCurrentStatus: order.value.status,
      ...(statusNote.value.trim() ? { notes: statusNote.value.trim() } : {}),
    })
    toast.success(t('orderDetail.statusChanged', { status: humanize(newStatus.value) }))
    statusDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}

const print = () => window.print()

const unsubscribe = notifications.subscribe((event, payload) => {
  if (event === 'order:updated' && payload.orderId === order.value?.id && !saving.value) load()
})
onMounted(load)
onBeforeUnmount(unsubscribe)
</script>

<style scoped>
.capitalize {
  text-transform: capitalize;
}
</style>
