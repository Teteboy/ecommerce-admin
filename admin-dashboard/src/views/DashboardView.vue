<template>
  <div>
    <PageHeader title="Dashboard">
      <template #subtitle>Welcome back, {{ authStore.user?.firstName }}. Figures cover the last 30 days ({{ period }}).</template>
      <v-btn variant="outlined" prepend-icon="mdi-refresh" :loading="isLoading" @click="load">Refresh</v-btn>
    </PageHeader>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-6">{{ loadError }}</v-alert>
    <v-alert v-if="excluded.length" type="info" variant="tonal" density="compact" class="mb-6">
      Revenue is shown in {{ currency }}. Orders in other currencies are not added in:
      {{ excluded.map((e) => `${e.orders} in ${e.currency}`).join(', ') }}.
    </v-alert>

    <v-row class="mb-2">
      <v-col cols="12" sm="6" md="3">
        <StatTile label="Orders" :value="formatNumber(stats.orders.total)" :tone="stats.orders.pending ? 'live' : 'neutral'" to="/orders">
          {{ formatNumber(stats.orders.pending) }} waiting for action
        </StatTile>
      </v-col>
      <v-col cols="12" sm="6" md="3">
        <StatTile label="Revenue from paid orders" :value="business.money(stats.orders.revenue30Days, currency)" tone="ok" to="/analytics">
          Average order {{ business.money(stats.orders.averageOrderValue, currency) }}
        </StatTile>
      </v-col>
      <v-col cols="12" sm="6" md="3">
        <StatTile
          label="Products"
          :value="formatNumber(stats.products.total)"
          :tone="stats.products.outOfStock ? 'danger' : stats.products.lowStock ? 'warn' : 'neutral'"
          :to="stats.products.lowStock + stats.products.outOfStock ? '/inventory' : '/products'"
        >
          {{ formatNumber(stats.products.active) }} active<template v-if="stats.products.lowStock + stats.products.outOfStock">, {{ formatNumber(stats.products.lowStock + stats.products.outOfStock) }} need stock</template>
        </StatTile>
      </v-col>
      <v-col cols="12" sm="6" md="3">
        <StatTile label="Customers" :value="formatNumber(stats.customers.total)" to="/customers">
          {{ formatNumber(stats.customers.new30Days) }} new in this period
        </StatTile>
      </v-col>
    </v-row>

    <v-row>
      <v-col cols="12" lg="8">
        <v-card class="dashboard-card pa-3 mb-6">
          <v-card-title class="d-flex align-center justify-space-between flex-wrap">
            <div>
              <h2 class="skz-card-title">Sales overview</h2>
              <p class="skz-card-subtitle">Daily revenue from paid orders</p>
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

        <v-card class="dashboard-card pa-3">
          <v-card-title class="d-flex align-center justify-space-between">
            <div>
              <h2 class="skz-card-title">Recent orders</h2>
              <p class="skz-card-subtitle">Latest orders, all statuses</p>
            </div>
            <v-btn variant="text" color="primary" to="/orders">View all</v-btn>
          </v-card-title>
          <v-card-text>
            <v-data-table :headers="orderHeaders" :items="recentOrders" :items-per-page="5" density="compact" class="transparent-table" hide-default-footer>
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
        <v-card class="dashboard-card pa-3 mb-6">
          <v-card-title>
            <h2 class="skz-card-title">Top products</h2>
            <p class="skz-card-subtitle">By revenue, last 30 days</p>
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

        <v-card class="dashboard-card pa-3">
          <v-card-title><h2 class="skz-card-title">Quick actions</h2></v-card-title>
          <v-card-text class="d-flex flex-column ga-2">
            <v-btn variant="tonal" color="primary" prepend-icon="mdi-plus" to="/products/create">Add product</v-btn>
            <v-btn variant="tonal" color="primary" prepend-icon="mdi-warehouse" to="/inventory">Review stock</v-btn>
            <v-btn variant="tonal" color="primary" prepend-icon="mdi-chart-line" to="/analytics">Open analytics</v-btn>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import StatTile from '@/components/StatTile.vue'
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
    { label: 'Revenue', data: series.value.map((s) => s.revenue), borderColor: '#0066B8', backgroundColor: 'rgba(0, 102, 184, 0.08)', borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.25, fill: true },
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
