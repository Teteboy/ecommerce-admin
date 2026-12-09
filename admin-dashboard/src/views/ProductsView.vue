<template>
  <div>
    <PageHeader :title="t('products.title')" :subtitle="t('products.subtitle')">
      <v-btn color="primary" prepend-icon="mdi-plus" to="/products/create">{{ t('products.add') }}</v-btn>
    </PageHeader>

    <v-row class="mb-2">
      <v-col cols="12" md="6">
        <v-text-field v-model="search" :label="t('products.search')" prepend-inner-icon="mdi-magnify" clearable @update:model-value="debouncedReload" />
      </v-col>
      <v-col cols="12" md="3">
        <v-select v-model="category" :items="categories" item-title="name" item-value="id" :label="t('products.category')" clearable @update:model-value="reload" />
      </v-col>
      <v-col cols="12" md="3">
        <v-select v-model="status" :items="statusOptions" :label="t('products.status')" clearable @update:model-value="reload" />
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
            <v-chip :color="item.is_active ? 'success' : 'grey'" size="small" variant="flat">{{ item.is_active ? t('common.active') : t('common.inactive') }}</v-chip>
          </template>
          <template #item.created_at="{ item }">{{ business.date(item.created_at) }}</template>
          <template #item.actions="{ item }">
            <v-menu>
              <template #activator="{ props }">
                <v-btn icon size="small" variant="text" v-bind="props" :aria-label="t('products.actions')"><v-icon>mdi-dots-vertical</v-icon></v-btn>
              </template>
              <v-list>
                <v-list-item prepend-icon="mdi-pencil" :title="t('products.edit')" :to="`/products/${item.id}/edit`" />
                <v-list-item :prepend-icon="item.is_active ? 'mdi-pause' : 'mdi-play'" :title="item.is_active ? t('products.deactivate') : t('products.activate')" @click="toggleActive(item)" />
                <v-divider />
                <v-list-item prepend-icon="mdi-delete" base-color="error" :title="t('products.delete')" @click="askDelete(item)" />
              </v-list>
            </v-menu>
          </template>
        </v-data-table-server>
      </v-card-text>
    </v-card>

    <v-dialog v-model="deleteDialog" max-width="440">
      <v-card>
        <v-card-title class="text-h6">{{ t('products.deleteTitle') }}</v-card-title>
        <v-card-text>
          {{ t('products.deleteText', { name: selected?.name ?? '' }) }}
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="deleteDialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="error" variant="text" :loading="isDeleting" @click="confirmDelete">{{ t('common.delete') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
import { useRoute } from 'vue-router'
import { categoryTree } from '@/utils/categories'
import type { ProductCategory } from '@/api/types'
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
const route = useRoute()
// Opened from the Categories page: /products?category=<id>
const category = ref<string | null>(typeof route.query.category === 'string' ? route.query.category : null)
const status = ref<string | null>(null)
const isLoading = ref(false)
const loadError = ref('')
const deleteDialog = ref(false)
const isDeleting = ref(false)
const selected = ref<Product | null>(null)

const statusOptions = computed(() => [
  { title: t('common.active'), value: 'active' },
  { title: t('common.inactive'), value: 'inactive' },
])

const headers = computed(() => [
  { title: '', key: 'image', sortable: false, width: '64px' },
  { title: t('table.product'), key: 'name' },
  { title: t('table.categories'), key: 'categories', sortable: false },
  { title: t('table.price'), key: 'price' },
  { title: t('table.stock'), key: 'stock_quantity' },
  { title: t('table.status'), key: 'is_active', sortable: false },
  { title: t('table.created'), key: 'created_at' },
  { title: '', key: 'actions', sortable: false, width: '56px' },
])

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
    loadError.value = errorMessage(e, t('products.loadFailed'))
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
    toast.success(p.is_active ? t('products.activated') : t('products.deactivated'))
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
    toast.success(res.data?.archived ? t('products.archived') : t('products.deleted'))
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
    categories.value = categoryTree(await api.get<ProductCategory[]>('/categories'), {}).map((r) => ({ ...r.category, name: `${'— '.repeat(r.depth)}${r.category.name}` }))
  } catch {
    categories.value = []
  }
})
onBeforeUnmount(() => {
  unsubscribe()
  clearTimeout(timer)
})
</script>
