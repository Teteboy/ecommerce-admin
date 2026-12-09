<template>
  <div>
    <v-row class="mb-6">
      <v-col cols="12">
        <div class="d-flex align-center justify-space-between flex-wrap ga-2">
          <div>
            <h1 class="text-h4 font-weight-bold mb-2">Analytics</h1>
            <p class="text-body-1 text-medium-emphasis">
              {{ rangeLabel }}<span v-if="data"> · compared with {{ business.date(data.comparisonPeriod.start) }} – {{ business.date(data.comparisonPeriod.end) }}</span>
            </p>
          </div>
          <v-btn variant="outlined" prepend-icon="mdi-download" :disabled="!data" @click="exportCsv">Export CSV</v-btn>
        </div>
      </v-col>
    </v-row>

    <v-row class="mb-4" align="center">
      <v-col cols="12" md="4">
        <v-btn-toggle v-model="preset" mandatory divided variant="outlined" density="comfortable" @update:model-value="applyPreset">
          <v-btn :value="7">7 days</v-btn>
          <v-btn :value="30">30 days</v-btn>
          <v-btn :value="90">90 days</v-btn>
          <v-btn :value="365">1 year</v-btn>
          <v-btn :value="0">Custom</v-btn>
        </v-btn-toggle>
      </v-col>
      <v-col cols="6" md="3"><v-text-field v-model="range.startDate" label="From" type="date" hide-details @update:model-value="preset = 0" /></v-col>
      <v-col cols="6" md="3"><v-text-field v-model="range.endDate" label="To" type="date" hide-details @update:model-value="preset = 0" /></v-col>
      <v-col cols="12" md="2"><v-btn color="primary" block :loading="isLoading" prepend-icon="mdi-refresh" @click="load">Apply</v-btn></v-col>
    </v-row>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>
    <v-alert v-if="data?.excludedCurrencies?.length" type="info" variant="tonal" density="compact" class="mb-4">
      Figures are in {{ data.currency }}. Orders in other currencies are not added in:
      {{ data.excludedCurrencies.map((e: any) => `${e.orders} in ${e.currency}`).join(', ') }}.
    </v-alert>

    <v-row class="mb-6">
      <v-col v-for="card in cards" :key="card.label" cols="12" sm="6" md="3">
        <v-card :class="['dashboard-card', 'pa-6', card.gradient]" elevation="0">
          <div class="d-flex align-center">
            <v-icon size="40" color="white" class="mr-4">{{ card.icon }}</v-icon>
            <div>
              <div class="text-h5 font-weight-bold text-white mb-1">{{ card.value }}</div>
              <div class="text-caption text-white opacity-8">{{ card.label }}</div>
            </div>
          </div>
          <div class="mt-4">
            <v-chip size="small" color="white" variant="outlined">
              <template v-if="card.growth === null">No earlier data to compare</template>
              <template v-else>
                <v-icon size="16" class="mr-1">{{ card.growth >= 0 ? 'mdi-trending-up' : 'mdi-trending-down' }}</v-icon>
                {{ formatPercent(card.growth) }} vs previous period
              </template>
            </v-chip>
          </div>
        </v-card>
      </v-col>
    </v-row>

    <v-row class="mb-6">
      <v-col cols="12" lg="8">
        <v-card class="dashboard-card pa-6">
          <v-card-title>
            <h2 class="text-h5 font-weight-bold mb-1">Revenue trend</h2>
            <p class="text-body-2 text-medium-emphasis mb-0">Paid orders per day</p>
          </v-card-title>
          <v-card-text>
            <div class="chart-container">
              <Line v-if="data?.revenueChart.labels.length" :data="revenueChartData" :options="moneyChartOptions" />
              <div v-else class="text-medium-emphasis text-center pa-12">No paid orders in this period.</div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
      <v-col cols="12" lg="4">
        <v-card class="dashboard-card pa-6">
          <v-card-title>
            <h2 class="text-h6 font-weight-bold mb-1">Top products</h2>
            <p class="text-caption text-medium-emphasis mb-0">By revenue in this period</p>
          </v-card-title>
          <v-card-text>
            <div v-if="!data?.topProducts.length" class="text-medium-emphasis">No sales in this period.</div>
            <div v-for="p in data?.topProducts ?? []" :key="p.id || p.sku" class="d-flex justify-space-between mb-3">
              <div>
                <div class="text-body-2 font-weight-medium">{{ p.name }}</div>
                <div class="text-caption text-medium-emphasis">{{ p.quantity_sold }} sold · {{ p.orders_count }} orders</div>
              </div>
              <div class="text-body-2 font-weight-bold">{{ business.money(p.revenue, data?.currency) }}</div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <v-row>
      <v-col cols="12" md="6">
        <v-card class="dashboard-card pa-6">
          <v-card-title><h2 class="text-h6 font-weight-bold mb-1">New customers</h2></v-card-title>
          <v-card-text>
            <div class="chart-container-small">
              <Bar v-if="data?.customerChart.labels.length" :data="customerChartData" :options="countChartOptions" />
              <div v-else class="text-medium-emphasis text-center pa-8">No new customers in this period.</div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
      <v-col cols="12" md="6">
        <v-card class="dashboard-card pa-6">
          <v-card-title><h2 class="text-h6 font-weight-bold mb-1">Orders by status</h2></v-card-title>
          <v-card-text>
            <div class="chart-container-small">
              <Doughnut v-if="statusTotal" :data="statusChartData" :options="doughnutOptions" />
              <div v-else class="text-medium-emphasis text-center pa-8">No orders in this period.</div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { Bar, Doughnut, Line } from 'vue-chartjs'
import { ArcElement, BarElement, CategoryScale, Chart as ChartJS, Filler, Legend, LinearScale, LineElement, PointElement, Title, Tooltip } from 'chart.js'
import { api, errorMessage } from '@/api/client'
import { useBusinessStore } from '@/stores/business'
import { formatNumber, formatPercent, humanize, lastNDays } from '@/utils/format'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Title, Tooltip, Legend, Filler)

const business = useBusinessStore()

const preset = ref(30)
const range = reactive(lastNDays(30))
const data = ref<any>(null)
const isLoading = ref(false)
const loadError = ref('')

const rangeLabel = computed(() => `${business.date(range.startDate)} – ${business.date(range.endDate)}`)

function applyPreset(days: number) {
  if (days) Object.assign(range, lastNDays(days))
  if (days) load()
}

const cards = computed(() => {
  const m = data.value?.metrics
  const cur = data.value?.currency
  return [
    { label: 'Orders', icon: 'mdi-shopping', gradient: 'stats-gradient-primary', value: formatNumber(m?.totalOrders ?? 0), growth: m?.orderGrowth ?? null },
    { label: 'Revenue (paid)', icon: 'mdi-cash-multiple', gradient: 'stats-gradient-success', value: business.money(m?.totalRevenue ?? 0, cur), growth: m?.revenueGrowth ?? null },
    { label: 'New customers', icon: 'mdi-account-plus', gradient: 'stats-gradient-info', value: formatNumber(m?.newCustomers ?? 0), growth: m?.customerGrowth ?? null },
    { label: 'Average order value', icon: 'mdi-receipt', gradient: 'stats-gradient-warning', value: business.money(m?.averageOrderValue ?? 0, cur), growth: m?.aovGrowth ?? null },
  ]
})

const revenueChartData = computed(() => ({
  labels: (data.value?.revenueChart.labels ?? []).map((d: string) => business.date(d)),
  datasets: [{ label: 'Revenue', data: data.value?.revenueChart.data ?? [], borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.1)', tension: 0.4, fill: true }],
}))
const customerChartData = computed(() => ({
  labels: (data.value?.customerChart.labels ?? []).map((d: string) => business.date(d)),
  datasets: [{ label: 'New customers', data: data.value?.customerChart.data ?? [], backgroundColor: '#10b981' }],
}))
const STATUS_ORDER = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded']
const statusTotal = computed(() => STATUS_ORDER.reduce((s, k) => s + (data.value?.statusDistribution?.[k] ?? 0), 0))
const statusChartData = computed(() => ({
  labels: STATUS_ORDER.map(humanize),
  datasets: [
    {
      data: STATUS_ORDER.map((k) => data.value?.statusDistribution?.[k] ?? 0),
      backgroundColor: ['#f59e0b', '#06b6d4', '#3b82f6', '#6366f1', '#10b981', '#ef4444', '#64748b'],
    },
  ],
}))

const moneyChartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c: any) => business.money(c.parsed.y, data.value?.currency) } } },
  scales: { y: { beginAtZero: true, ticks: { callback: (v: any) => business.money(v, data.value?.currency) } } },
}))
const countChartOptions = { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
const doughnutOptions = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' as const } } }

async function load() {
  if (range.startDate > range.endDate) {
    loadError.value = 'The start date must be on or before the end date.'
    return
  }
  isLoading.value = true
  loadError.value = ''
  try {
    await business.load()
    data.value = await api.get<any>('/analytics/comprehensive', { ...range })
  } catch (e) {
    loadError.value = errorMessage(e, 'Could not load analytics')
  } finally {
    isLoading.value = false
  }
}

function exportCsv() {
  if (!data.value) return
  const esc = (v: unknown) => `"${String(v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`
  const m = data.value.metrics
  const lines = [
    ['Period', range.startDate, range.endDate],
    ['Currency', data.value.currency],
    [],
    ['Metric', 'Value', 'Change vs previous period (%)'],
    ['Orders', m.totalOrders, m.orderGrowth ?? ''],
    ['Revenue (paid)', m.totalRevenue, m.revenueGrowth ?? ''],
    ['New customers', m.newCustomers, m.customerGrowth ?? ''],
    ['Average order value', m.averageOrderValue, m.aovGrowth ?? ''],
    [],
    ['Date', 'Revenue'],
    ...data.value.revenueChart.labels.map((l: string, i: number) => [l, data.value.revenueChart.data[i]]),
    [],
    ['Top product', 'SKU', 'Quantity sold', 'Revenue'],
    ...data.value.topProducts.map((p: any) => [p.name, p.sku, p.quantity_sold, p.revenue]),
  ]
  const blob = new Blob([lines.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `analytics-${range.startDate}-to-${range.endDate}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

onMounted(load)
</script>

<style scoped>
.chart-container-small {
  position: relative;
  height: 260px;
}

.chart-container {
  height: 300px;
  background: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 12px;
  padding: 1rem;
}
</style>