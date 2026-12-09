<template>
  <div>
    <v-row class="mb-6">
      <v-col cols="12">
        <div class="d-flex align-center justify-space-between flex-wrap ga-2">
          <div>
            <h1 class="text-h4 font-weight-bold mb-2">Dashboard</h1>
            <p class="text-body-1 text-medium-emphasis">
              Welcome back, {{ authStore.user?.firstName }}. Figures cover the last 30 days ({{ period }}).
            </p>
          </div>
          <v-btn color="primary" prepend-icon="mdi-refresh" :loading="isLoading" @click="load">Refresh</v-btn>
        </div>
      </v-col>
    </v-row>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-6">{{ loadError }}</v-alert>
    <v-alert v-if="excluded.length" type="info" variant="tonal" density="compact" class="mb-6">
      Revenue is shown in {{ currency }}. Orders in other currencies are not added in:
      {{ excluded.map((e) => `${e.orders} in ${e.currency}`).join(', ') }}.
    </v-alert>

    <v-row class="mb-6">
      <v-col cols="12" sm="6" md="3">
        <v-card class="dashboard-card stats-gradient-primary pa-6" elevation="0">
          <div class="d-flex align-center">
            <v-icon size="48" color="white" class="mr-4">mdi-shopping</v-icon>
            <div>
              <div class="text-h4 font-weight-bold text-white mb-1">{{ formatNumber(stats.orders.total) }}</div>
              <div class="text-caption text-white opacity-8">Orders</div>
            </div>
          </div>
          <div class="mt-4">
            <v-chip size="small" color="white" variant="outlined">
              <v-icon size="16" class="mr-1">mdi-clock-outline</v-icon>
              {{ stats.orders.pending }} pending
            </v-chip>
          </div>
        </v-card>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <v-card class="dashboard-card stats-gradient-success pa-6" elevation="0">
          <div class="d-flex align-center">
            <v-icon size="48" color="white" class="mr-4">mdi-cash-multiple</v-icon>
            <div>
              <div class="text-h5 font-weight-bold text-white mb-1">{{ business.money(stats.orders.revenue30Days, currency) }}</div>
              <div class="text-caption text-white opacity-8">Revenue (paid orders)</div>
            </div>
          </div>
          <div class="mt-4">
            <v-chip size="small" color="white" variant="outlined">
              Avg. {{ business.money(stats.orders.averageOrderValue, currency) }}
            </v-chip>
          </div>
        </v-card>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <v-card class="dashboard-card stats-gradient-warning pa-6" elevation="0">
          <div class="d-flex align-center">
            <v-icon size="48" color="white" class="mr-4">mdi-package-variant</v-icon>
            <div>
              <div class="text-h4 font-weight-bold text-white mb-1">{{ formatNumber(stats.products.total) }}</div>
              <div class="text-caption text-white opacity-8">Products</div>
            </div>
          </div>
          <div class="mt-4 d-flex ga-1 flex-wrap">
            <v-chip size="small" color="white" variant="outlined">{{ stats.products.active }} active</v-chip>
            <v-chip v-if="stats.products.lowStock + stats.products.outOfStock" size="small" color="white" variant="outlined" to="/inventory">
              {{ stats.products.lowStock + stats.products.outOfStock }} need stock
            </v-chip>
          </div>
        </v-card>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <v-card class="dashboard-card stats-gradient-info pa-6" elevation="0">
          <div class="d-flex align-center">
            <v-icon size="48" color="white" class="mr-4">mdi-account-group</v-icon>
            <div>
              <div class="text-h4 font-weight-bold text-white mb-1">{{ formatNumber(stats.customers.total) }}</div>
              <div class="text-caption text-white opacity-8">Customers</div>
            </div>
          </div>
          <div class="mt-4">
            <v-chip size="small" color="white" variant="outlined">
              <v-icon size="16" class="mr-1">mdi-account-plus</v-icon>
              {{ stats.customers.new30Days }} new
            </v-chip>
          </div>
        </v-card>
      </v-col>
    </v-row>

    <v-row>
      <v-col cols="12" lg="8">
        <v-card class="dashboard-card pa-6 mb-6">
          <v-card-title class="d-flex align-center justify-space-between flex-wrap">
            <div>
              <h2 class="text-h5 font-weight-bold mb-1">Sales overview</h2>
              <p class="text-body-2 text-medium-emphasis mb-0">Daily revenue from paid orders</p>
            </div>
            <v-btn-toggle v-model="chartDays" density="compact" mandatory variant="outlined" @update:model-value="loadChart">
              <v-btn :value="7">7d</v-btn>
              <v-btn :value="30">30d</v-btn>
              <v-btn :value="90">90d</v-btn>
            </v-btn-toggle>
          </v-card-title>
          <v-card-text>
            <div class="chart-container">
              <Line v-if="chartData.labels.length" :data="chartData" :options="chartOptions" />
              <div v-else class="text-medium-emphasis text-center pa-12">No paid orders in this period.</div>
            </div>
          </v-card-text>
        </v-card>

        <v-card class="dashboard-card pa-6">
          <v-card-title class="d-flex align-center justify-space-between">
            <div>
              <h2 class="text-h5 font-weight-bold mb-1">Recent orders</h2>
              <p class="text-body-2 text-medium-emphasis mb-0">Latest orders, all statuses</p>
            </div>
            <v-btn variant="text" color="primary" to="/orders" append-icon="mdi-arrow-right">View all</v-btn>
          </v-card-title>
          <v-card-text>
            <v-data-table :headers="orderHeaders" :items="recentOrders" :items-per-page="5" density="compact" class="transparent-table">
              <template #item.order_number="{ item }"><span class="text-no-wrap">{{ item.order_number }}</span></template>
              <template #item.customer="{ item }">{{ fullName(item.first_name, item.last_name, item.customer_email || '—') }}</template>
              <template #item.status="{ item }">
                <v-chip :color="STATUS_COLORS[item.status] || 'grey'" size="small" variant="flat">{{ humanize(item.status) }}</v-chip>
              </template>
              <template #item.total="{ item }">{{ business.money(item.total, item.currency) }}</template>
              <template #item.created_at="{ item }">{{ business.date(item.created_at) }}</template>
              <template #item.actions="{ item }">
                <v-btn icon size="small" variant="text" :to="`/orders/${item.id}`" aria-label="Open order"><v-icon>mdi-eye</v-icon></v-btn>
              </template>
            </v-data-table>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" lg="4">
        <v-card class="dashboard-card pa-6 mb-6">
          <v-card-title>
            <h2 class="text-h6 font-weight-bold mb-1">Top products</h2>
            <p class="text-caption text-medium-emphasis mb-0">By revenue, last 30 days</p>
          </v-card-title>
          <v-card-text>
            <div v-if="!topProducts.length" class="text-medium-emphasis">No sales yet in this period.</div>
            <div v-for="product in topProducts" :key="product.id || product.sku" class="mb-4">
              <div class="d-flex align-center justify-space-between">
                <div class="flex-grow-1">
                  <div class="text-body-2 font-weight-medium">{{ product.name }}</div>
                  <div class="text-caption text-medium-emphasis">{{ product.quantity_sold }} sold</div>
                </div>
                <div class="text-body-2 font-weight-bold">{{ business.money(product.revenue, currency) }}</div>
              </div>
              <v-progress-linear :model-value="topShare(product.revenue)" color="primary" height="4" rounded class="mt-2"></v-progress-linear>
            </div>
          </v-card-text>
        </v-card>

        <v-card class="dashboard-card pa-6">
          <v-card-title><h2 class="text-h6 font-weight-bold">Quick actions</h2></v-card-title>
          <v-card-text class="d-flex flex-column ga-2">
            <v-btn variant="tonal" prepend-icon="mdi-plus" to="/products/create">Add product</v-btn>
            <v-btn variant="tonal" prepend-icon="mdi-warehouse" to="/inventory">Review stock</v-btn>
            <v-btn variant="tonal" prepend-icon="mdi-chart-line" to="/analytics">Open analytics</v-btn>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { Line } from 'vue-chartjs'
import { CategoryScale, Chart as ChartJS, Filler, Legend, LinearScale, LineElement, PointElement, Title, Tooltip } from 'chart.js'
import { api, errorMessage } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { useBusinessStore } from '@/stores/business'
import { useNotificationStore } from '@/stores/notifications'
import { formatNumber, fullName, humanize, lastNDays, STATUS_COLORS, toNumber } from '@/utils/format'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler)

const authStore = useAuthStore()
const business = useBusinessStore()
const notifications = useNotificationStore()

const isLoading = ref(false)
const loadError = ref('')
const chartDays = ref(30)
const currency = ref<string | undefined>()
const period = ref('')
const excluded = ref<{ currency: string; orders: number }[]>([])

const stats = reactive({
  orders: { total: 0, pending: 0, completed: 0, paid: 0, revenue30Days: 0, averageOrderValue: 0 },
  products: { total: 0, active: 0, lowStock: 0, outOfStock: 0, totalStock: 0 },
  customers: { total: 0, new30Days: 0 },
})
const recentOrders = ref<any[]>([])
const topProducts = ref<any[]>([])
const series = ref<{ period: string; revenue: number }[]>([])

const chartData = computed(() => ({
  labels: series.value.map((s) => business.date(s.period)),
  datasets: [
    { label: 'Revenue', data: series.value.map((s) => s.revenue), borderColor: '#3b82f6', backgroundColor: 'rgba(59, 130, 246, 0.1)', tension: 0.4, fill: true },
  ],
}))

const chartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c: any) => business.money(c.parsed.y, currency.value) } } },
  scales: { y: { beginAtZero: true, ticks: { callback: (v: any) => business.money(v, currency.value) } } },
}))

const orderHeaders = [
  { title: 'Order #', key: 'order_number' },
  { title: 'Customer', key: 'customer', sortable: false },
  { title: 'Status', key: 'status' },
  { title: 'Total', key: 'total' },
  { title: 'Date', key: 'created_at' },
  { title: '', key: 'actions', sortable: false },
]

const topShare = (revenue: unknown) => {
  const max = Math.max(...topProducts.value.map((p) => toNumber(p.revenue)), 0)
  return max ? (toNumber(revenue) / max) * 100 : 0
}

async function load() {
  isLoading.value = true
  loadError.value = ''
  try {
    await business.load()
    const d = await api.get<any>('/analytics/dashboard/overview')
    Object.assign(stats.orders, d.overview.orders)
    Object.assign(stats.products, d.overview.products)
    Object.assign(stats.customers, d.overview.customers)
    currency.value = d.currency
    excluded.value = d.excludedCurrencies ?? []
    period.value = `${business.date(d.period.start)} – ${business.date(d.period.end)}`
    recentOrders.value = d.recentOrders
    topProducts.value = d.topProducts
    if (chartDays.value === 30) series.value = d.salesByDate
    else await loadChart()
  } catch (e) {
    loadError.value = errorMessage(e, 'Could not load the dashboard')
  } finally {
    isLoading.value = false
  }
}

async function loadChart() {
  try {
    const d = await api.get<any>('/analytics/sales', { ...lastNDays(chartDays.value), groupBy: 'day' })
    series.value = d.sales
  } catch (e) {
    loadError.value = errorMessage(e, 'Could not load the chart')
  }
}

const unsubscribe = notifications.subscribe((event) => {
  if (event.startsWith('order:')) load()
})
onMounted(load)
onBeforeUnmount(unsubscribe)
</script>

<style scoped>
.transparent-table :deep(.v-data-table__td),
.transparent-table :deep(.v-data-table__th) {
  border-bottom: 1px solid rgba(255, 255, 255, 0.2) !important;
}

.transparent-table :deep(.v-data-table__tbody tr:hover) {
  background: rgba(59, 130, 246, 0.1) !important;
  transform: scale(1.01);
  transition: all 0.3s ease;
}

/* Enhanced dashboard cards */
.dashboard-card {
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.95) 0%, rgba(255, 255, 255, 0.9) 100%);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.3);
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);
  border-radius: 16px;
  position: relative;
  overflow: hidden;
  transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1);
}

.dashboard-card::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background:
    radial-gradient(circle at 20% 20%, rgba(59, 130, 246, 0.05) 0%, transparent 50%),
    radial-gradient(circle at 80% 80%, rgba(147, 51, 234, 0.05) 0%, transparent 50%);
  opacity: 0.8;
  pointer-events: none;
}

.dashboard-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.15);
}

/* Enhanced stats cards with gradients */
.stats-gradient-primary {
  background: linear-gradient(135deg, #1e40af 0%, #3730a3 50%, #581c87 100%) !important;
  position: relative;
  overflow: hidden;
}

.stats-gradient-primary::before {
  content: '';
  position: absolute;
  top: -50%;
  left: -50%;
  width: 200%;
  height: 200%;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.1) 0%, transparent 70%);
  animation: pulse 4s ease-in-out infinite;
}

.stats-gradient-success {
  background: linear-gradient(135deg, #059669 0%, #0d9488 50%, #0f766e 100%) !important;
  position: relative;
  overflow: hidden;
}

.stats-gradient-success::before {
  content: '';
  position: absolute;
  top: -50%;
  right: -50%;
  width: 200%;
  height: 200%;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.1) 0%, transparent 70%);
  animation: pulse 4s ease-in-out infinite reverse;
}

.stats-gradient-warning {
  background: linear-gradient(135deg, #d97706 0%, #b45309 50%, #92400e 100%) !important;
  position: relative;
  overflow: hidden;
}

.stats-gradient-warning::before {
  content: '';
  position: absolute;
  bottom: -50%;
  left: -50%;
  width: 200%;
  height: 200%;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.1) 0%, transparent 70%);
  animation: pulse 4s ease-in-out infinite 1s;
}

.stats-gradient-info {
  background: linear-gradient(135deg, #0891b2 0%, #0e7490 50%, #155e75 100%) !important;
  position: relative;
  overflow: hidden;
}

.stats-gradient-info::before {
  content: '';
  position: absolute;
  bottom: -50%;
  right: -50%;
  width: 200%;
  height: 200%;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.1) 0%, transparent 70%);
  animation: pulse 4s ease-in-out infinite reverse 1s;
}

/* Enhanced chart container */
.chart-container {
  height: 300px;
  position: relative;
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.8) 0%, rgba(255, 255, 255, 0.6) 100%);
  border-radius: 12px;
  padding: 16px;
  box-shadow: inset 0 2px 8px rgba(0, 0, 0, 0.05);
}

/* Enhanced progress bars */
.v-progress-linear {
  border-radius: 4px;
  overflow: hidden;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.1);
}

/* Enhanced buttons */
.v-btn {
  border-radius: 12px;
  font-weight: 600;
  text-transform: none;
  box-shadow: 0 4px 15px rgba(0, 0, 0, 0.1);
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  position: relative;
  overflow: hidden;
}

.v-btn::before {
  content: '';
  position: absolute;
  top: 0;
  left: -100%;
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.2), transparent);
  transition: left 0.5s ease;
}

.v-btn:hover::before {
  left: 100%;
}

.v-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.15);
}

/* Enhanced chips */
.v-chip {
  border-radius: 20px;
  font-weight: 500;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

/* Floating animations */
@keyframes pulse {
  0%, 100% {
    transform: scale(1);
    opacity: 0.8;
  }
  50% {
    transform: scale(1.05);
    opacity: 1;
  }
}

/* Enhanced data table */
.v-data-table :deep(.v-data-table__thead th) {
  background: linear-gradient(145deg, rgba(59, 130, 246, 0.1) 0%, rgba(147, 51, 234, 0.05) 100%);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  font-size: 0.75rem;
}

.v-data-table :deep(.v-data-table__tbody tr) {
  transition: all 0.3s ease;
  border-radius: 8px;
}

.v-data-table :deep(.v-data-table__tbody tr:hover) {
  background: linear-gradient(145deg, rgba(59, 130, 246, 0.05) 0%, rgba(147, 51, 234, 0.02) 100%) !important;
  transform: scale(1.01);
}

/* Enhanced select dropdown */
.v-select {
  border-radius: 12px;
}

/* Page header enhancement */
.page-header {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.9) 0%, rgba(255, 255, 255, 0.7) 100%);
  border-radius: 16px;
  padding: 24px;
  margin-bottom: 24px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.3);
}
</style>