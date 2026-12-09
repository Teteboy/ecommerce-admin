<template>
  <div>
    <v-row class="mb-6">
      <v-col cols="12">
        <div class="d-flex align-center justify-space-between flex-wrap ga-2">
          <div class="d-flex align-center">
            <v-btn icon variant="text" class="mr-4" to="/orders" aria-label="Back to orders"><v-icon>mdi-arrow-left</v-icon></v-btn>
            <div>
              <h1 class="text-h4 font-weight-bold mb-2">Order {{ order?.order_number }}</h1>
              <p class="text-body-1 text-medium-emphasis">Placed {{ business.date(order?.created_at, true) }}</p>
            </div>
          </div>
          <div class="d-flex ga-2">
            <v-btn variant="outlined" prepend-icon="mdi-printer" :disabled="!order" @click="print">Print</v-btn>
            <v-menu v-if="order && allowed.length">
              <template #activator="{ props }">
                <v-btn color="primary" prepend-icon="mdi-swap-horizontal" v-bind="props">Change status</v-btn>
              </template>
              <v-list density="compact">
                <v-list-item v-for="s in allowed" :key="s" :title="humanize(s)" @click="askStatus(s)" />
              </v-list>
            </v-menu>
          </div>
        </div>
      </v-col>
    </v-row>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-6">{{ loadError }}</v-alert>
    <v-skeleton-loader v-if="isLoading && !order" type="article, table" />

    <v-row v-if="order">
      <v-col cols="12" lg="8">
        <v-card class="dashboard-card pa-6 mb-6">
          <v-card-title class="d-flex align-center justify-space-between">
            <h2 class="text-h6 font-weight-bold">Status</h2>
            <div class="d-flex ga-2">
              <v-chip :color="STATUS_COLORS[order.status]" variant="flat">{{ humanize(order.status) }}</v-chip>
              <v-chip :color="STATUS_COLORS[order.payment_status]" variant="tonal">Payment: {{ humanize(order.payment_status) }}</v-chip>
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
            <p v-if="!order.status_history.length" class="text-medium-emphasis">No status history recorded for this order.</p>
          </v-card-text>
        </v-card>

        <v-card class="dashboard-card pa-6 mb-6">
          <v-card-title><h2 class="text-h6 font-weight-bold">Items</h2></v-card-title>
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

        <v-card v-if="order.notes" class="dashboard-card pa-6">
          <v-card-title><h2 class="text-h6 font-weight-bold">Notes</h2></v-card-title>
          <v-card-text class="text-pre-wrap">{{ order.notes }}</v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" lg="4">
        <v-card class="dashboard-card pa-6 mb-6">
          <v-card-title><h2 class="text-h6 font-weight-bold">Customer</h2></v-card-title>
          <v-card-text>
            <template v-if="order.customer">
              <div class="font-weight-medium mb-1">{{ fullName(order.customer.firstName, order.customer.lastName, '—') }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ order.customer.email }}</div>
              <div v-if="order.customer.phone" class="text-body-2 text-medium-emphasis">{{ order.customer.phone }}</div>
              <div v-if="order.customer.company" class="text-body-2 text-medium-emphasis">{{ order.customer.company }}</div>
            </template>
            <p v-else class="text-medium-emphasis">No customer linked to this order.</p>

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
              <p v-else class="text-body-2 text-medium-emphasis">Not provided</p>
            </template>
          </v-card-text>
        </v-card>

        <v-card class="dashboard-card pa-6">
          <v-card-title><h2 class="text-h6 font-weight-bold">Summary</h2></v-card-title>
          <v-card-text>
            <div class="d-flex justify-space-between mb-2"><span>Subtotal</span><span>{{ business.money(order.subtotal, order.currency) }}</span></div>
            <div class="d-flex justify-space-between mb-2"><span>Shipping</span><span>{{ business.money(order.shipping_amount, order.currency) }}</span></div>
            <div class="d-flex justify-space-between mb-2"><span>Discount</span><span>− {{ business.money(order.discount_amount, order.currency) }}</span></div>
            <div class="d-flex justify-space-between mb-2"><span>Tax</span><span>{{ business.money(order.tax_amount, order.currency) }}</span></div>
            <v-divider class="my-3" />
            <div class="d-flex justify-space-between text-h6 font-weight-bold"><span>Total</span><span>{{ business.money(order.total, order.currency) }}</span></div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <v-dialog v-model="statusDialog" max-width="440">
      <v-card>
        <v-card-title class="text-h6">Change order status</v-card-title>
        <v-card-text>
          <p class="mb-4">Move this order from <strong>{{ humanize(order?.status || '') }}</strong> to <strong>{{ humanize(newStatus) }}</strong>?</p>
          <v-alert v-if="newStatus === 'cancelled'" type="warning" variant="tonal" density="compact" class="mb-4">
            Reserved stock is returned to inventory when an order that has not shipped is cancelled. This cannot be undone.
          </v-alert>
          <v-textarea v-model="statusNote" label="Note (optional)" rows="2" counter="1000" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="statusDialog = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="confirmStatus">Confirm</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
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
const isLoading = ref(false)
const loadError = ref('')
const saving = ref(false)
const statusDialog = ref(false)
const newStatus = ref<OrderStatus>('pending')
const statusNote = ref('')

const allowed = computed(() => (order.value ? ORDER_TRANSITIONS[order.value.status] : []))
const addressBlocks = computed(() => [
  { label: 'Shipping address', address: order.value?.shipping_address ?? null },
  { label: 'Billing address', address: order.value?.billing_address ?? null },
])

const itemHeaders = [
  { title: 'Product', key: 'productName' },
  { title: 'Quantity', key: 'quantity', align: 'end' as const },
  { title: 'Unit price', key: 'price', align: 'end' as const },
  { title: 'Total', key: 'total', align: 'end' as const },
]

async function load() {
  isLoading.value = true
  loadError.value = ''
  try {
    await business.load()
    order.value = await api.get<OrderDetail>(`/orders/${encodeURIComponent(route.params.id as string)}`)
  } catch (e) {
    loadError.value = errorMessage(e, 'Could not load the order')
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
    toast.success(`Order is now ${humanize(newStatus.value)}`)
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
.transparent-table :deep(.v-data-table__td),
.transparent-table :deep(.v-data-table__th) {
  border-bottom: 1px solid rgba(148, 163, 184, 0.2) !important;
}

.capitalize {
  text-transform: capitalize;
}
</style>