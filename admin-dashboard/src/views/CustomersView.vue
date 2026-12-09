<template>
  <div>
    <v-row class="mb-6">
      <v-col cols="12">
        <div class="d-flex align-center justify-space-between flex-wrap ga-2">
          <div>
            <h1 class="text-h4 font-weight-bold mb-2">Customers</h1>
            <p class="text-body-1 text-medium-emphasis">Customer records and purchase history</p>
          </div>
          <v-btn color="primary" prepend-icon="mdi-plus" @click="openEdit(null)">Add customer</v-btn>
        </div>
      </v-col>
    </v-row>

    <v-row class="mb-6">
      <v-col cols="12" sm="4">
        <v-card class="dashboard-card stats-gradient-primary pa-6" elevation="0">
          <div class="text-h4 font-weight-bold text-white mb-1">{{ stats.total }}</div>
          <div class="text-caption text-white opacity-8">Customers</div>
        </v-card>
      </v-col>
      <v-col cols="12" sm="4">
        <v-card class="dashboard-card stats-gradient-success pa-6" elevation="0">
          <div class="text-h4 font-weight-bold text-white mb-1">{{ stats.new_last_30_days }}</div>
          <div class="text-caption text-white opacity-8">New in the last 30 days</div>
        </v-card>
      </v-col>
      <v-col cols="12" sm="4">
        <v-card class="dashboard-card stats-gradient-info pa-6" elevation="0">
          <div class="text-h4 font-weight-bold text-white mb-1">{{ stats.accepts_marketing }}</div>
          <div class="text-caption text-white opacity-8">Accept marketing</div>
        </v-card>
      </v-col>
    </v-row>

    <v-row class="mb-2">
      <v-col cols="12" md="6">
        <v-text-field v-model="search" label="Search name, e-mail or company" prepend-inner-icon="mdi-magnify" clearable @update:model-value="debouncedReload" />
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
          <template #item.last_order_date="{ item }">{{ item.last_order_date ? business.date(item.last_order_date) : 'Never' }}</template>
          <template #item.created_at="{ item }">{{ business.date(item.created_at) }}</template>
          <template #item.actions="{ item }">
            <v-menu>
              <template #activator="{ props }">
                <v-btn icon size="small" variant="text" v-bind="props" aria-label="Customer actions"><v-icon>mdi-dots-vertical</v-icon></v-btn>
              </template>
              <v-list density="compact">
                <v-list-item prepend-icon="mdi-history" title="Purchase history" @click="openHistory(item)" />
                <v-list-item prepend-icon="mdi-pencil" title="Edit" @click="openEdit(item)" />
                <v-divider />
                <v-list-item prepend-icon="mdi-delete" base-color="error" title="Delete" @click="askDelete(item)" />
              </v-list>
            </v-menu>
          </template>
        </v-data-table-server>
      </v-card-text>
    </v-card>

    <v-dialog v-model="editDialog" max-width="560">
      <v-card>
        <v-card-title class="text-h6">{{ editing ? 'Edit customer' : 'Add customer' }}</v-card-title>
        <v-card-text>
          <v-form v-model="editValid">
            <v-text-field v-model="editForm.email" label="E-mail *" type="email" :rules="[(v: string) => /.+@.+\..+/.test(v) || 'Enter a valid e-mail']" />
            <v-row>
              <v-col cols="6"><v-text-field v-model="editForm.firstName" label="First name" /></v-col>
              <v-col cols="6"><v-text-field v-model="editForm.lastName" label="Last name" /></v-col>
            </v-row>
            <v-text-field v-model="editForm.phone" label="Phone" />
            <v-text-field v-model="editForm.company" label="Company" />
            <v-switch v-model="editForm.acceptsMarketing" color="primary" label="Accepts marketing" hide-details />
          </v-form>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="editDialog = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :disabled="!editValid" :loading="saving" @click="saveCustomer">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="historyDialog" max-width="760">
      <v-card>
        <v-card-title class="text-h6">Orders of {{ historyFor ? fullName(historyFor.first_name, historyFor.last_name, historyFor.email) : '' }}</v-card-title>
        <v-card-text>
          <v-data-table :headers="historyHeaders" :items="history" :loading="historyLoading" density="compact" :items-per-page="10">
            <template #item.order_number="{ item }"><router-link :to="`/orders/${item.id}`">{{ item.order_number }}</router-link></template>
            <template #item.status="{ item }"><v-chip :color="STATUS_COLORS[item.status]" size="small" variant="flat">{{ humanize(item.status) }}</v-chip></template>
            <template #item.total="{ item }">{{ business.money(item.total, item.currency) }}</template>
            <template #item.created_at="{ item }">{{ business.date(item.created_at) }}</template>
          </v-data-table>
        </v-card-text>
        <v-card-actions><v-spacer /><v-btn variant="text" @click="historyDialog = false">Close</v-btn></v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="deleteDialog" max-width="460">
      <v-card>
        <v-card-title class="text-h6">Delete customer</v-card-title>
        <v-card-text>
          Delete {{ selected?.email }}? A customer who has orders is anonymised instead: their personal data is removed, the orders are kept for your records. This cannot be undone.
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="deleteDialog = false">Cancel</v-btn>
          <v-btn color="error" variant="text" :loading="saving" @click="confirmDelete">Delete</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useToast } from 'vue-toastification'
import { api, errorMessage } from '@/api/client'
import type { Customer, OrderSummary, Pagination } from '@/api/types'
import { useBusinessStore } from '@/stores/business'
import { fullName, humanize, STATUS_COLORS } from '@/utils/format'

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

const headers = [
  { title: 'Customer', key: 'name', sortable: false },
  { title: 'Company', key: 'company', sortable: false },
  { title: 'Orders', key: 'total_orders', sortable: false },
  { title: 'Spent (paid)', key: 'total_spent', sortable: false },
  { title: 'Last order', key: 'last_order_date', sortable: false },
  { title: 'Since', key: 'created_at', sortable: false },
  { title: '', key: 'actions', sortable: false, width: '56px' },
]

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
    loadError.value = errorMessage(e, 'Could not load customers')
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
    toast.success('Customer saved')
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
const historyHeaders = [
  { title: 'Order', key: 'order_number' },
  { title: 'Status', key: 'status' },
  { title: 'Total', key: 'total' },
  { title: 'Date', key: 'created_at' },
]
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
    const res = await api.delete(`/customers/${selected.value.id}`)
    toast.success(res.message || 'Customer deleted')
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

<style scoped>
.transparent-table :deep(.v-data-table__td),
.transparent-table :deep(.v-data-table__th) {
  border-bottom: 1px solid rgba(148, 163, 184, 0.2) !important;
}

.transparent-table :deep(.v-data-table__tbody tr:hover) {
  background: rgba(59, 130, 246, 0.05) !important;
}
</style>