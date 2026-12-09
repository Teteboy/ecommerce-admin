<template>
  <div>
    <PageHeader title="Analytics">
      <template #subtitle>{{ rangeLabel }}<span v-if="data">, compared with {{ business.date(data.comparisonPeriod.start) }} – {{ business.date(data.comparisonPeriod.end) }}</span></template>
      <v-btn variant="outlined" prepend-icon="mdi-download" :disabled="!data" @click="exportCsv">Export CSV</v-btn>
    </PageHeader>

    <v-row class="mb-4" align="center">
      <v-col cols="12" lg="5">
        <v-btn-toggle v-model="preset" mandatory divided variant="outlined" density="comfortable" class="skz-toggle-wrap" @update:model-value="applyPreset">
          <v-btn :value="7">7 days</v-btn>
          <v-btn :value="30">30 days</v-btn>
          <v-btn :value="90">90 days</v-btn>
          <v-btn :value="365">1 year</v-btn>
          <v-btn :value="0">Custom</v-btn>
        </v-btn-toggle>
      </v-col>
      <v-col cols="6" sm="4" lg="3"><v-text-field v-model="range.startDate" label="From" type="date" hide-details @update:model-value="preset = 0" /></v-col>
      <v-col cols="6" sm="4" lg="2"><v-text-field v-model="range.endDate" label="To" type="date" hide-details @update:model-value="preset = 0" /></v-col>
      <v-col cols="12" sm="4" lg="2"><v-btn color="primary" block :loading="isLoading" @click="load">Apply dates</v-btn></v-col>
    </v-row>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>
    <v-alert v-if="data?.excludedCurrencies?.length" type="info" variant="tonal" density="compact" class="mb-4">
      Figures are in {{ data.currency }}. Orders in other currencies are not added in:
      {{ data.excludedCurrencies.map((e: any) => `${e.orders} in ${e.currency}`).join(', ') }}.
    </v-alert>

    <v-row class="mb-2">
      <v-col v-for="card in cards" :key="card.label" cols="12" sm="6" md="3">
        <StatTile :label="card.label" :value="card.value" :tone="card.growth === null ? 'neutral' : card.growth >= 0 ? 'ok' : 'warn'">
          <template v-if="card.growth === null">No earlier data to compare</template>
          <template v-else>{{ formatPercent(card.growth) }} compared with the previous period</template>
        </StatTile>
      </v-col>
    </v-row>

    <v-row class="mb-6">
      <v-col cols="12" lg="8">
        <v-card class="dashboard-card pa-3">
          <v-card-title>
            <h2 class="skz-card-title">Revenue trend</h2>
            <p class="skz-card-subtitle">Paid orders per day</p>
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
        <v-card class="dashboard-card pa-3">
          <v-card-title>
            <h2 class="skz-card-title">Top products</h2>
            <p class="skz-card-subtitle">By revenue in this period</p>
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
        <v-card class="dashboard-card pa-3">
          <v-card-title><h2 class="skz-card-title">New customers</h2></v-card-title>
          <v-card-text>
            <div class="chart-container-small">
              <Bar v-if="data?.customerChart.labels.length" :data="customerChartData" :options="countChartOptions" />
              <div v-else class="text-medium-emphasis text-center pa-8">No new customers in this period.</div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
      <v-col cols="12" md="6">
        <v-card class="dashboard-card pa-3">
          <v-card-title><h2 class="skz-card-title">Orders by status</h2></v-card-title>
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
import PageHeader from '@/components/PageHeader.vue'
import StatTile from '@/components/StatTile.vue'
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
    { label: 'Orders', value: formatNumber(m?.totalOrders ?? 0), growth: m?.orderGrowth ?? null },
    { label: 'Revenue from paid orders', value: business.money(m?.totalRevenue ?? 0, cur), growth: m?.revenueGrowth ?? null },
    { label: 'New customers', value: formatNumber(m?.newCustomers ?? 0), growth: m?.customerGrowth ?? null },
    { label: 'Average order value', value: business.money(m?.averageOrderValue ?? 0, cur), growth: m?.aovGrowth ?? null },
  ]
})

const revenueChartData = computed(() => ({
  labels: (data.value?.revenueChart.labels ?? []).map((d: string) => business.date(d)),
  datasets: [{ label: 'Revenue', data: data.value?.revenueChart.data ?? [], borderColor: '#0066B8', backgroundColor: 'rgba(0, 102, 184, 0.08)', borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.25, fill: true }],
}))
const customerChartData = computed(() => ({
  labels: (data.value?.customerChart.labels ?? []).map((d: string) => business.date(d)),
  datasets: [{ label: 'New customers', data: data.value?.customerChart.data ?? [], backgroundColor: '#0088E0', borderRadius: 3, maxBarThickness: 28 }],
}))
const STATUS_ORDER = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded']
const statusTotal = computed(() => STATUS_ORDER.reduce((s, k) => s + (data.value?.statusDistribution?.[k] ?? 0), 0))
const statusChartData = computed(() => ({
  labels: STATUS_ORDER.map(humanize),
  datasets: [
    {
      data: STATUS_ORDER.map((k) => data.value?.statusDistribution?.[k] ?? 0),
      // Waiting (amber), the three in-progress steps in brand blues from light to deep, then done, cancelled, refunded.
      backgroundColor: ['#D89B2B', '#50C0F0', '#0088E0', '#00336F', '#1C8A5A', '#C8102E', '#9AA1AC'],
      borderColor: '#FFFFFF',
      borderWidth: 2,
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
