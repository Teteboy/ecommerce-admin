<template>
  <div>
    <PageHeader :title="t('dashboard.title')">
      <template #subtitle>{{ t('dashboard.welcome', { name: authStore.user?.firstName ?? '', period }) }}</template>
      <v-btn variant="outlined" prepend-icon="mdi-refresh" :loading="isLoading" @click="load">{{ t('common.refresh') }}</v-btn>
    </PageHeader>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-6">{{ loadError }}</v-alert>
    <v-alert v-if="excluded.length" type="info" variant="tonal" density="compact" class="mb-6">
      {{ t('dashboard.excluded', { currency, list: excluded.map((e) => t('dashboard.excludedItem', { n: e.orders, currency: e.currency })).join(', ') }) }}
    </v-alert>

    <v-row class="mb-2">
      <v-col cols="12" sm="6" md="3">
        <StatTile :label="t('dashboard.orders')" :value="formatNumber(stats.orders.total)" :tone="stats.orders.pending ? 'live' : 'neutral'" to="/orders">
          {{ t('dashboard.waiting', { n: formatNumber(stats.orders.pending) }) }}
        </StatTile>
      </v-col>
      <v-col cols="12" sm="6" md="3">
        <StatTile :label="t('dashboard.revenue')" :value="business.money(stats.orders.revenue30Days, currency)" tone="ok" to="/analytics">
          {{ t('dashboard.averageOrder', { amount: business.money(stats.orders.averageOrderValue, currency) }) }}
        </StatTile>
      </v-col>
      <v-col cols="12" sm="6" md="3">
        <StatTile
          :label="t('dashboard.products')"
          :value="formatNumber(stats.products.total)"
          :tone="stats.products.outOfStock ? 'danger' : stats.products.lowStock ? 'warn' : 'neutral'"
          :to="stats.products.lowStock + stats.products.outOfStock ? '/inventory' : '/products'"
        >
          {{ t('dashboard.productsActive', { n: formatNumber(stats.products.active) }) }}<template v-if="stats.products.lowStock + stats.products.outOfStock">, {{ t('dashboard.needStock', { n: formatNumber(stats.products.lowStock + stats.products.outOfStock) }) }}</template>
        </StatTile>
      </v-col>
      <v-col cols="12" sm="6" md="3">
        <StatTile :label="t('dashboard.customers')" :value="formatNumber(stats.customers.total)" to="/customers">
          {{ t('dashboard.newCustomers', { n: formatNumber(stats.customers.new30Days) }) }}
        </StatTile>
      </v-col>
    </v-row>

    <v-row>
      <v-col cols="12" lg="8">
        <v-card class="dashboard-card pa-3 mb-6">
          <v-card-title class="d-flex align-center justify-space-between flex-wrap">
            <div>
              <h2 class="skz-card-title">{{ t('dashboard.salesOverview') }}</h2>
              <p class="skz-card-subtitle">{{ t('dashboard.salesOverviewHint') }}</p>
            </div>
            <v-btn-toggle v-model="chartDays" density="compact" mandatory variant="outlined" @update:model-value="loadChart">
              <v-btn :value="7">{{ t('dashboard.days', { n: 7 }) }}</v-btn>
              <v-btn :value="30">{{ t('dashboard.days', { n: 30 }) }}</v-btn>
              <v-btn :value="90">{{ t('dashboard.days', { n: 90 }) }}</v-btn>
            </v-btn-toggle>
          </v-card-title>
          <v-card-text>
            <div class="chart-container">
              <Line v-if="chartData.labels.length" :data="chartData" :options="chartOptions" />
              <div v-else class="text-medium-emphasis text-center pa-12">{{ t('dashboard.noPaidOrders') }}</div>
            </div>
          </v-card-text>
        </v-card>

        <v-card class="dashboard-card pa-3">
          <v-card-title class="d-flex align-center justify-space-between">
            <div>
              <h2 class="skz-card-title">{{ t('dashboard.recentOrders') }}</h2>
              <p class="skz-card-subtitle">{{ t('dashboard.recentOrdersHint') }}</p>
            </div>
            <v-btn variant="text" color="primary" to="/orders">{{ t('common.viewAll') }}</v-btn>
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
                <v-btn icon size="small" variant="text" :to="`/orders/${item.id}`" :aria-label="t('dashboard.openOrder')"><v-icon>mdi-eye</v-icon></v-btn>
              </template>
            </v-data-table>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" lg="4">
        <v-card class="dashboard-card pa-3 mb-6">
          <v-card-title>
            <h2 class="skz-card-title">{{ t('dashboard.topProducts') }}</h2>
            <p class="skz-card-subtitle">{{ t('dashboard.topProductsHint') }}</p>
          </v-card-title>
          <v-card-text>
            <div v-if="!topProducts.length" class="text-medium-emphasis">{{ t('dashboard.noSales') }}</div>
            <div v-for="product in topProducts" :key="product.id || product.sku" class="mb-4">
              <div class="d-flex align-center justify-space-between">
                <div class="flex-grow-1">
                  <div class="text-body-2 font-weight-medium">{{ product.name }}</div>
                  <div class="text-caption text-medium-emphasis">{{ t('dashboard.sold', { n: formatNumber(product.quantity_sold) }) }}</div>
                </div>
                <div class="text-body-2 font-weight-bold">{{ business.money(product.revenue, currency) }}</div>
              </div>
              <v-progress-linear :model-value="topShare(product.revenue)" color="primary" height="4" rounded class="mt-2"></v-progress-linear>
            </div>
          </v-card-text>
        </v-card>

        <v-card class="dashboard-card pa-3">
          <v-card-title><h2 class="skz-card-title">{{ t('dashboard.quickActions') }}</h2></v-card-title>
          <v-card-text class="d-flex flex-column ga-2">
            <v-btn variant="tonal" color="primary" prepend-icon="mdi-plus" to="/products/create">{{ t('dashboard.addProduct') }}</v-btn>
            <v-btn variant="tonal" color="primary" prepend-icon="mdi-warehouse" to="/inventory">{{ t('dashboard.reviewStock') }}</v-btn>
            <v-btn variant="tonal" color="primary" prepend-icon="mdi-chart-line" to="/analytics">{{ t('dashboard.openAnalytics') }}</v-btn>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import StatTile from '@/components/StatTile.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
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
    { label: t('dashboard.revenueSeries'), data: series.value.map((s) => s.revenue), borderColor: '#0066B8', backgroundColor: 'rgba(0, 102, 184, 0.08)', borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.25, fill: true },
  ],
}))

const chartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c: any) => business.money(c.parsed.y, currency.value) } } },
  scales: { y: { beginAtZero: true, ticks: { callback: (v: any) => business.money(v, currency.value) } } },
}))

const orderHeaders = computed(() => [
  { title: t('table.orderNumber'), key: 'order_number' },
  { title: t('table.customer'), key: 'customer', sortable: false },
  { title: t('table.status'), key: 'status' },
  { title: t('table.total'), key: 'total' },
  { title: t('table.date'), key: 'created_at' },
  { title: '', key: 'actions', sortable: false },
])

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
    loadError.value = errorMessage(e, t('dashboard.loadFailed'))
  } finally {
    isLoading.value = false
  }
}

async function loadChart() {
  try {
    const d = await api.get<any>('/analytics/sales', { ...lastNDays(chartDays.value), groupBy: 'day' })
    series.value = d.sales
  } catch (e) {
    loadError.value = errorMessage(e, t('dashboard.chartFailed'))
  }
}

const unsubscribe = notifications.subscribe((event) => {
  if (event.startsWith('order:')) load()
})
onMounted(load)
onBeforeUnmount(unsubscribe)
</script>
