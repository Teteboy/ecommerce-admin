<template>
  <div>
    <PageHeader :title="t('customers.title')" :subtitle="t('customers.subtitle')">
      <v-btn color="primary" prepend-icon="mdi-plus" @click="openEdit(null)">{{ t('customers.add') }}</v-btn>
    </PageHeader>

    <v-row class="mb-2">
      <v-col cols="12" sm="4"><StatTile :label="t('customers.total')" :value="formatNumber(stats.total)" /></v-col>
      <v-col cols="12" sm="4"><StatTile :label="t('customers.new30')" :value="formatNumber(stats.new_last_30_days)" :tone="stats.new_last_30_days ? 'ok' : 'neutral'" /></v-col>
      <v-col cols="12" sm="4"><StatTile :label="t('customers.marketing')" :value="formatNumber(stats.accepts_marketing)" /></v-col>
    </v-row>

    <v-row class="mb-2">
      <v-col cols="12" md="6">
        <v-text-field v-model="search" :label="t('customers.search')" prepend-inner-icon="mdi-magnify" clearable @update:model-value="debouncedReload" />
      </v-col>
    </v-row>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>

    <v-card class="dashboard-card">
      <v-card-text>
        <v-data-table-server
          v-model:items-per-page="limit"
          v-model:page="page"
          :headers="headers"
          :items="customers"
          :items-length="total"
          :loading="isLoading"
          density="compact"
          class="transparent-table"
          @update:options="load"
        >
          <template #item.name="{ item }">
            <div class="font-weight-medium">{{ fullName(item.first_name, item.last_name) }}</div>
            <div class="text-caption text-medium-emphasis">{{ item.email }}</div>
          </template>
          <template #item.total_spent="{ item }">
            <span class="font-weight-medium">{{ business.money(item.total_spent, currency) }}</span>
          </template>
          <template #item.last_order_date="{ item }">{{ item.last_order_date ? business.date(item.last_order_date) : t('customers.never') }}</template>
          <template #item.created_at="{ item }">{{ business.date(item.created_at) }}</template>
          <template #item.actions="{ item }">
            <v-menu>
              <template #activator="{ props }">
                <v-btn icon size="small" variant="text" v-bind="props" :aria-label="t('customers.actions')"><v-icon>mdi-dots-vertical</v-icon></v-btn>
              </template>
              <v-list density="compact">
                <v-list-item prepend-icon="mdi-history" :title="t('customers.history')" @click="openHistory(item)" />
                <v-list-item prepend-icon="mdi-pencil" :title="t('customers.edit')" @click="openEdit(item)" />
                <v-divider />
                <v-list-item prepend-icon="mdi-delete" base-color="error" :title="t('customers.delete')" @click="askDelete(item)" />
              </v-list>
            </v-menu>
          </template>
        </v-data-table-server>
      </v-card-text>
    </v-card>

    <v-dialog v-model="editDialog" max-width="560">
      <v-card>
        <v-card-title class="text-h6">{{ editing ? t('customers.editTitle') : t('customers.add') }}</v-card-title>
        <v-card-text>
          <v-form v-model="editValid">
            <v-text-field v-model="editForm.email" :label="t('customers.email')" type="email" :rules="[(v: string) => /.+@.+\..+/.test(v) || t('validation.email')]" />
            <v-row>
              <v-col cols="6"><v-text-field v-model="editForm.firstName" :label="t('customers.firstName')" /></v-col>
              <v-col cols="6"><v-text-field v-model="editForm.lastName" :label="t('customers.lastName')" /></v-col>
            </v-row>
            <v-text-field v-model="editForm.phone" :label="t('customers.phone')" />
            <v-text-field v-model="editForm.company" :label="t('customers.company')" />
            <v-switch v-model="editForm.acceptsMarketing" color="primary" :label="t('customers.acceptsMarketing')" hide-details />
          </v-form>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="editDialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :disabled="!editValid" :loading="saving" @click="saveCustomer">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="historyDialog" max-width="760">
      <v-card>
        <v-card-title class="text-h6">{{ t('customers.ordersOf', { name: historyFor ? fullName(historyFor.first_name, historyFor.last_name, historyFor.email) : '' }) }}</v-card-title>
        <v-card-text>
          <v-data-table :headers="historyHeaders" :items="history" :loading="historyLoading" density="compact" :items-per-page="10">
            <template #item.order_number="{ item }"><router-link :to="`/orders/${item.id}`">{{ item.order_number }}</router-link></template>
            <template #item.status="{ item }"><v-chip :color="STATUS_COLORS[item.status]" size="small" variant="flat">{{ humanize(item.status) }}</v-chip></template>
            <template #item.total="{ item }">{{ business.money(item.total, item.currency) }}</template>
            <template #item.created_at="{ item }">{{ business.date(item.created_at) }}</template>
          </v-data-table>
        </v-card-text>
        <v-card-actions><v-spacer /><v-btn variant="text" @click="historyDialog = false">{{ t('common.close') }}</v-btn></v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="deleteDialog" max-width="460">
      <v-card>
        <v-card-title class="text-h6">{{ t('customers.deleteTitle') }}</v-card-title>
        <v-card-text>
          {{ t('customers.deleteText', { email: selected?.email ?? '' }) }}
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="deleteDialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="error" variant="text" :loading="saving" @click="confirmDelete">{{ t('common.delete') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import StatTile from '@/components/StatTile.vue'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
import { useToast } from 'vue-toastification'
import { api, errorMessage } from '@/api/client'
import type { Customer, OrderSummary, Pagination } from '@/api/types'
import { useBusinessStore } from '@/stores/business'
import { formatNumber, fullName, humanize, STATUS_COLORS } from '@/utils/format'

const toast = useToast()
const business = useBusinessStore()

const customers = ref<Customer[]>([])
const total = ref(0)
const page = ref(1)
const limit = ref(20)
const search = ref('')
const currency = ref<string | undefined>()
const stats = reactive({ total: 0, new_last_30_days: 0, accepts_marketing: 0 })
const isLoading = ref(false)
const loadError = ref('')
const saving = ref(false)

const headers = computed(() => [
  { title: t('table.customer'), key: 'name', sortable: false },
  { title: t('table.company'), key: 'company', sortable: false },
  { title: t('table.orders'), key: 'total_orders', sortable: false },
  { title: t('table.spentPaid'), key: 'total_spent', sortable: false },
  { title: t('table.lastOrder'), key: 'last_order_date', sortable: false },
  { title: t('table.since'), key: 'created_at', sortable: false },
  { title: '', key: 'actions', sortable: false, width: '56px' },
])

async function load() {
  isLoading.value = true
  loadError.value = ''
  try {
    const data = await api.get<{ customers: Customer[]; currency: string; stats: typeof stats; pagination: Pagination }>('/customers', {
      page: page.value,
      limit: limit.value,
      search: search.value || undefined,
    })
    customers.value = data.customers
    total.value = data.pagination.total
    currency.value = data.currency
    Object.assign(stats, data.stats)
  } catch (e) {
    loadError.value = errorMessage(e, t('customers.loadFailed'))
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

// Create / edit
const editDialog = ref(false)
const editValid = ref(false)
const editing = ref<Customer | null>(null)
const editForm = reactive({ email: '', firstName: '', lastName: '', phone: '', company: '', acceptsMarketing: false })

function openEdit(c: Customer | null) {
  editing.value = c
  Object.assign(editForm, {
    email: c?.email ?? '',
    firstName: c?.first_name ?? '',
    lastName: c?.last_name ?? '',
    phone: c?.phone ?? '',
    company: c?.company ?? '',
    acceptsMarketing: c?.accepts_marketing ?? false,
  })
  editDialog.value = true
}

async function saveCustomer() {
  saving.value = true
  const body = {
    email: editForm.email.trim(),
    firstName: editForm.firstName.trim() || null,
    lastName: editForm.lastName.trim() || null,
    phone: editForm.phone.trim() || null,
    company: editForm.company.trim() || null,
    acceptsMarketing: editForm.acceptsMarketing,
  }
  try {
    if (editing.value) await api.patch(`/customers/${editing.value.id}`, body)
    else await api.post('/customers', body)
    toast.success(t('customers.saved'))
    editDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}

// Purchase history
const historyDialog = ref(false)
const historyFor = ref<Customer | null>(null)
const history = ref<OrderSummary[]>([])
const historyLoading = ref(false)
const historyHeaders = computed(() => [
  { title: t('table.order'), key: 'order_number' },
  { title: t('table.status'), key: 'status' },
  { title: t('table.total'), key: 'total' },
  { title: t('table.date'), key: 'created_at' },
])
async function openHistory(c: Customer) {
  historyFor.value = c
  history.value = []
  historyDialog.value = true
  historyLoading.value = true
  try {
    history.value = (await api.get<{ orders: OrderSummary[] }>(`/customers/${c.id}/orders`, { limit: 100 })).orders
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    historyLoading.value = false
  }
}

// Delete
const deleteDialog = ref(false)
const selected = ref<Customer | null>(null)
function askDelete(c: Customer) {
  selected.value = c
  deleteDialog.value = true
}
async function confirmDelete() {
  if (!selected.value) return
  saving.value = true
  try {
    const res = await api.delete<{ anonymised: boolean }>(`/customers/${selected.value.id}`)
    toast.success(res.data?.anonymised ? t('customers.anonymised') : t('customers.deleted'))
    deleteDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}

onMounted(() => business.load().catch(() => undefined))
onBeforeUnmount(() => clearTimeout(timer))
</script>
