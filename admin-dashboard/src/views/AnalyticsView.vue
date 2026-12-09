<template>
  <div>
    <PageHeader :title="t('analytics.title')">
      <template #subtitle>{{ rangeLabel }}<span v-if="data">{{ t('analytics.comparedWith', { start: business.date(data.comparisonPeriod.start), end: business.date(data.comparisonPeriod.end) }) }}</span></template>
      <v-btn variant="outlined" prepend-icon="mdi-download" :disabled="!data" @click="exportCsv">{{ t('analytics.exportCsv') }}</v-btn>
    </PageHeader>

    <v-row class="mb-4" align="center">
      <v-col cols="12" lg="5">
        <v-btn-toggle v-model="preset" mandatory divided variant="outlined" density="comfortable" class="skz-toggle-wrap" @update:model-value="applyPreset">
          <v-btn :value="7">{{ t('analytics.days', { n: 7 }) }}</v-btn>
          <v-btn :value="30">{{ t('analytics.days', { n: 30 }) }}</v-btn>
          <v-btn :value="90">{{ t('analytics.days', { n: 90 }) }}</v-btn>
          <v-btn :value="365">{{ t('analytics.year') }}</v-btn>
          <v-btn :value="0">{{ t('analytics.custom') }}</v-btn>
        </v-btn-toggle>
      </v-col>
      <v-col cols="6" sm="4" lg="3"><v-text-field v-model="range.startDate" :label="t('analytics.from')" type="date" hide-details @update:model-value="preset = 0" /></v-col>
      <v-col cols="6" sm="4" lg="2"><v-text-field v-model="range.endDate" :label="t('analytics.to')" type="date" hide-details @update:model-value="preset = 0" /></v-col>
      <v-col cols="12" sm="4" lg="2"><v-btn color="primary" block :loading="isLoading" @click="load">{{ t('analytics.apply') }}</v-btn></v-col>
    </v-row>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>
    <v-alert v-if="data?.excludedCurrencies?.length" type="info" variant="tonal" density="compact" class="mb-4">
      {{ t('analytics.excluded', { currency: data.currency, list: data.excludedCurrencies.map((e: any) => t('dashboard.excludedItem', { n: e.orders, currency: e.currency })).join(', ') }) }}
    </v-alert>

    <v-row class="mb-2">
      <v-col v-for="card in cards" :key="card.label" cols="12" sm="6" md="3">
        <StatTile :label="card.label" :value="card.value" :tone="card.growth === null ? 'neutral' : card.growth >= 0 ? 'ok' : 'warn'">
          <template v-if="card.growth === null">{{ t('analytics.noEarlier') }}</template>
          <template v-else>{{ t('analytics.vsPrevious', { change: formatPercent(card.growth) }) }}</template>
        </StatTile>
      </v-col>
    </v-row>

    <v-row class="mb-6">
      <v-col cols="12" lg="8">
        <v-card class="dashboard-card pa-3">
          <v-card-title>
            <h2 class="skz-card-title">{{ t('analytics.revenueTrend') }}</h2>
            <p class="skz-card-subtitle">{{ t('analytics.revenueTrendHint') }}</p>
          </v-card-title>
          <v-card-text>
            <div class="chart-container">
              <Line v-if="data?.revenueChart.labels.length" :data="revenueChartData" :options="moneyChartOptions" />
              <div v-else class="text-medium-emphasis text-center pa-12">{{ t('analytics.noPaidOrders') }}</div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
      <v-col cols="12" lg="4">
        <v-card class="dashboard-card pa-3">
          <v-card-title>
            <h2 class="skz-card-title">{{ t('analytics.topProducts') }}</h2>
            <p class="skz-card-subtitle">{{ t('analytics.topProductsHint') }}</p>
          </v-card-title>
          <v-card-text>
            <div v-if="!data?.topProducts.length" class="text-medium-emphasis">{{ t('analytics.noSales') }}</div>
            <div v-for="p in data?.topProducts ?? []" :key="p.id || p.sku" class="d-flex justify-space-between mb-3">
              <div>
                <div class="text-body-2 font-weight-medium">{{ p.name }}</div>
                <div class="text-caption text-medium-emphasis">{{ t('analytics.soldOrders', { sold: formatNumber(p.quantity_sold), orders: formatNumber(p.orders_count) }) }}</div>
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
          <v-card-title><h2 class="skz-card-title">{{ t('analytics.newCustomers') }}</h2></v-card-title>
          <v-card-text>
            <div class="chart-container-small">
              <Bar v-if="data?.customerChart.labels.length" :data="customerChartData" :options="countChartOptions" />
              <div v-else class="text-medium-emphasis text-center pa-8">{{ t('analytics.noNewCustomers') }}</div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
      <v-col cols="12" md="6">
        <v-card class="dashboard-card pa-3">
          <v-card-title><h2 class="skz-card-title">{{ t('analytics.ordersByStatus') }}</h2></v-card-title>
          <v-card-text>
            <div class="chart-container-small">
              <Doughnut v-if="statusTotal" :data="statusChartData" :options="doughnutOptions" />
              <div v-else class="text-medium-emphasis text-center pa-8">{{ t('analytics.noOrders') }}</div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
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
    { label: t('analytics.orders'), value: formatNumber(m?.totalOrders ?? 0), growth: m?.orderGrowth ?? null },
    { label: t('analytics.revenuePaid'), value: business.money(m?.totalRevenue ?? 0, cur), growth: m?.revenueGrowth ?? null },
    { label: t('analytics.newCustomers'), value: formatNumber(m?.newCustomers ?? 0), growth: m?.customerGrowth ?? null },
    { label: t('analytics.aov'), value: business.money(m?.averageOrderValue ?? 0, cur), growth: m?.aovGrowth ?? null },
  ]
})

const revenueChartData = computed(() => ({
  labels: (data.value?.revenueChart.labels ?? []).map((d: string) => business.date(d)),
  datasets: [{ label: t('analytics.revenue'), data: data.value?.revenueChart.data ?? [], borderColor: '#0066B8', backgroundColor: 'rgba(0, 102, 184, 0.08)', borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.25, fill: true }],
}))
const customerChartData = computed(() => ({
  labels: (data.value?.customerChart.labels ?? []).map((d: string) => business.date(d)),
  datasets: [{ label: t('analytics.newCustomers'), data: data.value?.customerChart.data ?? [], backgroundColor: '#0088E0', borderRadius: 3, maxBarThickness: 28 }],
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
    loadError.value = t('analytics.badRange')
    return
  }
  isLoading.value = true
  loadError.value = ''
  try {
    await business.load()
    data.value = await api.get<any>('/analytics/comprehensive', { ...range })
  } catch (e) {
    loadError.value = errorMessage(e, t('analytics.loadFailed'))
  } finally {
    isLoading.value = false
  }
}

function exportCsv() {
  if (!data.value) return
  const esc = (v: unknown) => `"${String(v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`
  const m = data.value.metrics
  const lines = [
    [t('analyticsCsv.period'), range.startDate, range.endDate],
    [t('analyticsCsv.currency'), data.value.currency],
    [],
    [t('analyticsCsv.metric'), t('analyticsCsv.value'), t('analyticsCsv.change')],
    [t('analytics.orders'), m.totalOrders, m.orderGrowth ?? ''],
    [t('analyticsCsv.revenuePaid'), m.totalRevenue, m.revenueGrowth ?? ''],
    [t('analytics.newCustomers'), m.newCustomers, m.customerGrowth ?? ''],
    [t('analytics.aov'), m.averageOrderValue, m.aovGrowth ?? ''],
    [],
    [t('analyticsCsv.date'), t('analytics.revenue')],
    ...data.value.revenueChart.labels.map((l: string, i: number) => [l, data.value.revenueChart.data[i]]),
    [],
    [t('analyticsCsv.topProduct'), t('analyticsCsv.sku'), t('analyticsCsv.quantitySold'), t('analytics.revenue')],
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
