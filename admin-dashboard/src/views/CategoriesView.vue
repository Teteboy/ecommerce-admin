<template>
  <div>
    <PageHeader title="Categories" subtitle="Group products so they are easier to find and analyse. Categories can be nested up to three levels.">
      <v-btn color="primary" prepend-icon="mdi-plus" @click="openCreate(null)">Add category</v-btn>
    </PageHeader>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>

    <v-card class="dashboard-card">
      <div class="d-flex align-center flex-wrap ga-4 pa-4">
        <v-text-field
          v-model="search"
          prepend-inner-icon="mdi-magnify"
          label="Search categories"
          density="compact"
          hide-details
          clearable
          style="max-width: 320px"
        />
        <v-spacer />
        <v-switch v-model="showInactive" color="primary" hide-details density="compact" label="Show inactive categories" />
      </div>
      <v-divider />

      <v-progress-linear v-if="loading" indeterminate color="primary" />
      <div v-if="!loading && !rows.length" class="skz-empty">
        <p class="skz-empty__title">{{ categories.length ? 'No category matches' : 'No categories yet' }}</p>
        <p class="skz-empty__text">{{ categories.length ? 'Try another search.' : 'Create your first category, for example "Rice and grains".' }}</p>
        <v-btn v-if="!categories.length" color="primary" @click="openCreate(null)">Add category</v-btn>
      </div>

      <v-table v-else class="transparent-table">
        <thead>
          <tr>
            <th>Name</th>
            <th class="text-end">Products</th>
            <th>Status</th>
            <th class="text-end" style="width: 160px"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.category.id">
            <td>
              <div class="skz-cat" :style="{ paddingLeft: `${row.depth * 24}px` }">
                <span v-if="row.depth" class="skz-cat__branch" aria-hidden="true"></span>
                <span>
                  <span class="font-weight-medium">{{ row.category.name }}</span>
                  <span v-if="row.category.description" class="d-block text-caption text-medium-emphasis">{{ row.category.description }}</span>
                </span>
              </div>
            </td>
            <td class="text-end">
              <router-link v-if="row.category.productCount" :to="`/products?category=${row.category.id}`" class="brand-link">{{ formatNumber(row.category.productCount) }}</router-link>
              <span v-else class="text-medium-emphasis">0</span>
            </td>
            <td>
              <v-chip size="small" variant="tonal" :color="row.category.isActive ? 'success' : undefined">{{ row.category.isActive ? 'Active' : 'Inactive' }}</v-chip>
            </td>
            <td class="text-end text-no-wrap">
              <v-btn v-if="row.depth < MAX_DEPTH - 1" icon variant="text" size="small" :aria-label="`Add a sub-category to ${row.category.name}`" @click="openCreate(row.category.id)">
                <v-icon size="18">mdi-file-tree-outline</v-icon>
                <v-tooltip activator="parent" location="top">Add a sub-category</v-tooltip>
              </v-btn>
              <v-btn icon variant="text" size="small" :aria-label="`Edit ${row.category.name}`" @click="openEdit(row.category)">
                <v-icon size="18">mdi-pencil-outline</v-icon>
              </v-btn>
              <v-btn icon variant="text" size="small" :aria-label="`Delete ${row.category.name}`" @click="confirmDelete(row.category)">
                <v-icon size="18">mdi-delete-outline</v-icon>
              </v-btn>
            </td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="dialog" max-width="560" :persistent="saving">
      <v-card>
        <v-card-title class="pt-5 px-6"><h2 class="skz-card-title">{{ editing ? 'Edit category' : 'Add category' }}</h2></v-card-title>
        <v-card-text class="px-6">
          <v-alert v-if="formError" type="error" variant="tonal" density="compact" class="mb-4">{{ formError }}</v-alert>
          <v-form v-model="formValid" @submit.prevent="save">
            <v-text-field v-model="form.name" label="Name *" :rules="[(v: string) => !!v?.trim() || 'Required', (v: string) => v.length <= 255 || 'At most 255 characters']" autofocus class="mb-2" />
            <v-autocomplete
              v-model="form.parentId"
              :items="parentOptions"
              item-title="title"
              item-value="value"
              label="Inside"
              hint="Leave empty for a top-level category"
              persistent-hint
              clearable
              class="mb-2"
            />
            <v-textarea v-model="form.description" label="Description" rows="2" auto-grow counter="2000" class="mb-2" />
            <v-switch v-model="form.isActive" color="primary" label="Active (offered when editing products)" hide-details />
          </v-form>
        </v-card-text>
        <v-card-actions class="px-6 pb-5">
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="dialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="!formValid" @click="save">{{ editing ? 'Save changes' : 'Add category' }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="deleteDialog" max-width="480">
      <v-card v-if="toDelete">
        <v-card-title class="pt-5 px-6"><h2 class="skz-card-title">Delete “{{ toDelete.name }}”?</h2></v-card-title>
        <v-card-text class="px-6">
          <template v-if="toDelete.productCount || toDelete.childCount">
            This category is used by {{ toDelete.productCount }} product(s) and has {{ toDelete.childCount }} sub-categor{{ toDelete.childCount === 1 ? 'y' : 'ies' }}.
            Move them first, or make the category inactive instead.
          </template>
          <template v-else>The category is removed. Products are not affected.</template>
        </v-card-text>
        <v-card-actions class="px-6 pb-5">
          <v-spacer />
          <v-btn variant="text" @click="deleteDialog = false">Cancel</v-btn>
          <v-btn v-if="toDelete.productCount || toDelete.childCount" color="primary" :loading="saving" @click="deactivate(toDelete)">Make inactive</v-btn>
          <v-btn v-else color="error" :loading="saving" @click="remove(toDelete)">Delete category</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useToast } from 'vue-toastification'
import PageHeader from '@/components/PageHeader.vue'
import { api, errorMessage } from '@/api/client'
import type { ProductCategory } from '@/api/types'
import { formatNumber } from '@/utils/format'
import { categoryTree } from '@/utils/categories'

const MAX_DEPTH = 3
const toast = useToast()

const categories = ref<ProductCategory[]>([])
const loading = ref(false)
const loadError = ref('')
const search = ref('')
const showInactive = ref(false)

const dialog = ref(false)
const editing = ref<ProductCategory | null>(null)
const form = reactive({ name: '', parentId: null as string | null, description: '', isActive: true })
const formValid = ref(false)
const formError = ref('')
const saving = ref(false)
const deleteDialog = ref(false)
const toDelete = ref<ProductCategory | null>(null)

const rows = computed(() => categoryTree(categories.value, { search: search.value }))

/** Possible parents: not the category itself or its descendants, and not at the deepest level. */
const parentOptions = computed(() => {
  const all = categoryTree(categories.value, {})
  const blocked = new Set<string>()
  if (editing.value) {
    blocked.add(editing.value.id)
    let grew = true
    while (grew) {
      grew = false
      for (const c of categories.value) if (c.parentId && blocked.has(c.parentId) && !blocked.has(c.id)) (blocked.add(c.id), (grew = true))
    }
  }
  return all.filter((r) => r.depth < MAX_DEPTH - 1 && !blocked.has(r.category.id)).map((r) => ({ value: r.category.id, title: `${'— '.repeat(r.depth)}${r.category.name}` }))
})

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    categories.value = await api.get<ProductCategory[]>('/categories', { includeInactive: showInactive.value })
  } catch (e) {
    loadError.value = errorMessage(e, 'Could not load categories')
  } finally {
    loading.value = false
  }
}
watch(showInactive, load)

function openCreate(parentId: string | null) {
  editing.value = null
  Object.assign(form, { name: '', parentId, description: '', isActive: true })
  formError.value = ''
  dialog.value = true
}

function openEdit(c: ProductCategory) {
  editing.value = c
  Object.assign(form, { name: c.name, parentId: c.parentId, description: c.description ?? '', isActive: c.isActive })
  formError.value = ''
  dialog.value = true
}

async function save() {
  saving.value = true
  formError.value = ''
  const body = { name: form.name.trim(), parentId: form.parentId || null, description: form.description.trim() || null, isActive: form.isActive }
  try {
    if (editing.value) {
      await api.put(`/categories/${editing.value.id}`, body)
      toast.success(`Saved “${body.name}”`)
    } else {
      await api.post('/categories', body)
      toast.success(`Added “${body.name}”`)
    }
    dialog.value = false
    await load()
  } catch (e) {
    formError.value = errorMessage(e, 'Could not save the category')
  } finally {
    saving.value = false
  }
}

function confirmDelete(c: ProductCategory) {
  toDelete.value = c
  deleteDialog.value = true
}

async function remove(c: ProductCategory) {
  saving.value = true
  try {
    await api.delete(`/categories/${c.id}`)
    toast.success(`Deleted “${c.name}”`)
    deleteDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e, 'Could not delete the category'))
  } finally {
    saving.value = false
  }
}

async function deactivate(c: ProductCategory) {
  saving.value = true
  try {
    await api.put(`/categories/${c.id}`, { isActive: false })
    toast.success(`“${c.name}” is now inactive`)
    deleteDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e, 'Could not change the category'))
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.skz-cat {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding-top: 8px;
  padding-bottom: 8px;
}
.skz-cat__branch {
  flex: none;
  width: 12px;
  height: 12px;
  margin-top: 2px;
  border-left: 1px solid var(--skz-hairline-strong);
  border-bottom: 1px solid var(--skz-hairline-strong);
}
.skz-empty {
  padding: 40px 16px;
  text-align: center;
}
.skz-empty__title {
  margin: 0 0 4px;
  font-weight: 600;
  color: var(--skz-ink);
}
.skz-empty__text {
  margin: 0 0 16px;
  color: var(--skz-ink-2);
}
</style>
