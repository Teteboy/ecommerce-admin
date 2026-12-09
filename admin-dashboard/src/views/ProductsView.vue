<template>
  <div>
    <v-row class="mb-6">
      <v-col cols="12">
        <div class="d-flex align-center justify-space-between flex-wrap ga-2">
          <div>
            <h1 class="text-h4 font-weight-bold mb-2">Products</h1>
            <p class="text-body-1 text-medium-emphasis">Manage your product catalogue</p>
          </div>
          <v-btn color="primary" prepend-icon="mdi-plus" to="/products/create">Add product</v-btn>
        </div>
      </v-col>
    </v-row>

    <v-row class="mb-2">
      <v-col cols="12" md="6">
        <v-text-field v-model="search" label="Search name, SKU or description" prepend-inner-icon="mdi-magnify" clearable @update:model-value="debouncedReload" />
      </v-col>
      <v-col cols="12" md="3">
        <v-select v-model="category" :items="categories" item-title="name" item-value="id" label="Category" clearable @update:model-value="reload" />
      </v-col>
      <v-col cols="12" md="3">
        <v-select v-model="status" :items="statusOptions" label="Status" clearable @update:model-value="reload" />
      </v-col>
    </v-row>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>

    <v-card class="dashboard-card">
      <v-card-text>
        <v-data-table-server
          v-model:items-per-page="limit"
          v-model:page="page"
          v-model:sort-by="sortBy"
          :headers="headers"
          :items="products"
          :items-length="total"
          :loading="isLoading"
          density="compact"
          class="transparent-table"
          @update:options="load"
        >
          <template #item.image="{ item }">
            <v-avatar size="40" rounded="lg" color="surface-variant">
              <v-img v-if="item.image" :src="item.image" :alt="item.name" cover />
              <v-icon v-else size="20">mdi-image-off-outline</v-icon>
            </v-avatar>
          </template>
          <template #item.name="{ item }">
            <div class="d-flex flex-column">
              <router-link :to="`/products/${item.id}/edit`" class="font-weight-medium text-decoration-none">{{ item.name }}</router-link>
              <span class="text-caption text-medium-emphasis">{{ item.sku }}</span>
            </div>
          </template>
          <template #item.categories="{ item }">
            <span class="text-caption">{{ item.categories.map((c) => c.name).join(', ') || '—' }}</span>
          </template>
          <template #item.price="{ item }">
            <span class="font-weight-medium">{{ business.money(item.price) }}</span>
          </template>
          <template #item.stock_quantity="{ item }">
            <v-chip :color="stockColor(item)" size="small" variant="flat">{{ item.stock_quantity }}</v-chip>
          </template>
          <template #item.is_active="{ item }">
            <v-chip :color="item.is_active ? 'success' : 'grey'" size="small" variant="flat">{{ item.is_active ? 'Active' : 'Inactive' }}</v-chip>
          </template>
          <template #item.created_at="{ item }">{{ business.date(item.created_at) }}</template>
          <template #item.actions="{ item }">
            <v-menu>
              <template #activator="{ props }">
                <v-btn icon size="small" variant="text" v-bind="props" aria-label="Product actions"><v-icon>mdi-dots-vertical</v-icon></v-btn>
              </template>
              <v-list>
                <v-list-item prepend-icon="mdi-pencil" title="Edit" :to="`/products/${item.id}/edit`" />
                <v-list-item :prepend-icon="item.is_active ? 'mdi-pause' : 'mdi-play'" :title="item.is_active ? 'Deactivate' : 'Activate'" @click="toggleActive(item)" />
                <v-divider />
                <v-list-item prepend-icon="mdi-delete" base-color="error" title="Delete" @click="askDelete(item)" />
              </v-list>
            </v-menu>
          </template>
        </v-data-table-server>
      </v-card-text>
    </v-card>

    <v-dialog v-model="deleteDialog" max-width="440">
      <v-card>
        <v-card-title class="text-h6">Delete product</v-card-title>
        <v-card-text>
          Delete “{{ selected?.name }}”? If the product appears in existing orders it is archived instead, so order history stays intact.
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="deleteDialog = false">Cancel</v-btn>
          <v-btn color="error" variant="text" :loading="isDeleting" @click="confirmDelete">Delete</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useToast } from 'vue-toastification'
import { api, errorMessage } from '@/api/client'
import type { Category, Pagination, Product } from '@/api/types'
import { useBusinessStore } from '@/stores/business'
import { useNotificationStore } from '@/stores/notifications'

const toast = useToast()
const business = useBusinessStore()
const notifications = useNotificationStore()

const products = ref<Product[]>([])
const categories = ref<Category[]>([])
const total = ref(0)
const page = ref(1)
const limit = ref(20)
const sortBy = ref<{ key: string; order: 'asc' | 'desc' }[]>([{ key: 'created_at', order: 'desc' }])
const search = ref('')
const category = ref<string | null>(null)
const status = ref<string | null>(null)
const isLoading = ref(false)
const loadError = ref('')
const deleteDialog = ref(false)
const isDeleting = ref(false)
const selected = ref<Product | null>(null)

const statusOptions = [
  { title: 'Active', value: 'active' },
  { title: 'Inactive', value: 'inactive' },
]

const headers = [
  { title: '', key: 'image', sortable: false, width: '64px' },
  { title: 'Product', key: 'name' },
  { title: 'Categories', key: 'categories', sortable: false },
  { title: 'Price', key: 'price' },
  { title: 'Stock', key: 'stock_quantity' },
  { title: 'Status', key: 'is_active', sortable: false },
  { title: 'Created', key: 'created_at' },
  { title: '', key: 'actions', sortable: false, width: '56px' },
]

const stockColor = (p: Product) => (p.stock_quantity === 0 ? 'error' : p.stock_quantity <= p.low_stock_threshold ? 'warning' : 'success')

async function load() {
  isLoading.value = true
  loadError.value = ''
  try {
    const s = sortBy.value[0]
    const data = await api.get<{ products: Product[]; pagination: Pagination }>('/products', {
      page: page.value,
      limit: limit.value,
      search: search.value || undefined,
      category: category.value,
      status: status.value,
      sortBy: s?.key,
      sortOrder: s?.order,
    })
    products.value = data.products
    total.value = data.pagination.total
  } catch (e) {
    loadError.value = errorMessage(e, 'Could not load products')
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

async function toggleActive(p: Product) {
  try {
    await api.patch(`/products/${p.id}`, { isActive: !p.is_active })
    p.is_active = !p.is_active
    toast.success(p.is_active ? 'Product activated' : 'Product deactivated')
  } catch (e) {
    toast.error(errorMessage(e))
  }
}

function askDelete(p: Product) {
  selected.value = p
  deleteDialog.value = true
}

async function confirmDelete() {
  if (!selected.value) return
  isDeleting.value = true
  try {
    const res = await api.delete<{ archived: boolean }>(`/products/${selected.value.id}`)
    toast.success(res.message || 'Product deleted')
    deleteDialog.value = false
    selected.value = null
    await load()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    isDeleting.value = false
  }
}

const unsubscribe = notifications.subscribe((event) => {
  if (event.startsWith('product:') && !isLoading.value) load()
})

onMounted(async () => {
  business.load().catch(() => undefined)
  try {
    categories.value = await api.get<Category[]>('/products/categories/all')
  } catch {
    categories.value = []
  }
})
onBeforeUnmount(() => {
  unsubscribe()
  clearTimeout(timer)
})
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