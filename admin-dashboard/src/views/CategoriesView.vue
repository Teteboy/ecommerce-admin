<template>
  <div>
    <PageHeader :title="t('categories.title')" :subtitle="t('categories.subtitle')">
      <v-btn color="primary" prepend-icon="mdi-plus" @click="openCreate(null)">{{ t('categories.add') }}</v-btn>
    </PageHeader>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>

    <v-card class="dashboard-card">
      <div class="d-flex align-center flex-wrap ga-4 pa-4">
        <v-text-field
          v-model="search"
          prepend-inner-icon="mdi-magnify"
          :label="t('categories.search')"
          density="compact"
          hide-details
          clearable
          style="max-width: 320px"
        />
        <v-spacer />
        <v-switch v-model="showInactive" color="primary" hide-details density="compact" :label="t('categories.showInactive')" />
      </div>
      <v-divider />

      <v-progress-linear v-if="loading" indeterminate color="primary" />
      <div v-if="!loading && !rows.length" class="skz-empty">
        <p class="skz-empty__title">{{ categories.length ? t('categories.noMatch') : t('categories.empty') }}</p>
        <p class="skz-empty__text">{{ categories.length ? t('categories.tryAnother') : t('categories.emptyHint') }}</p>
        <v-btn v-if="!categories.length" color="primary" @click="openCreate(null)">{{ t('categories.add') }}</v-btn>
      </div>

      <v-table v-else class="transparent-table">
        <thead>
          <tr>
            <th>{{ t('categories.name') }}</th>
            <th class="text-end">{{ t('categories.products') }}</th>
            <th>{{ t('categories.status') }}</th>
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
              <v-chip size="small" variant="tonal" :color="row.category.isActive ? 'success' : undefined">{{ row.category.isActive ? t('common.active') : t('common.inactive') }}</v-chip>
            </td>
            <td class="text-end text-no-wrap">
              <v-btn v-if="row.depth < MAX_DEPTH - 1" icon variant="text" size="small" :aria-label="t('categories.addSubTo', { name: row.category.name })" @click="openCreate(row.category.id)">
                <v-icon size="18">mdi-file-tree-outline</v-icon>
                <v-tooltip activator="parent" location="top">{{ t('categories.addSub') }}</v-tooltip>
              </v-btn>
              <v-btn icon variant="text" size="small" :aria-label="t('categories.editName', { name: row.category.name })" @click="openEdit(row.category)">
                <v-icon size="18">mdi-pencil-outline</v-icon>
              </v-btn>
              <v-btn icon variant="text" size="small" :aria-label="t('categories.deleteName', { name: row.category.name })" @click="confirmDelete(row.category)">
                <v-icon size="18">mdi-delete-outline</v-icon>
              </v-btn>
            </td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="dialog" max-width="560" :persistent="saving">
      <v-card>
        <v-card-title class="pt-5 px-6"><h2 class="skz-card-title">{{ editing ? t('categories.editTitle') : t('categories.add') }}</h2></v-card-title>
        <v-card-text class="px-6">
          <v-alert v-if="formError" type="error" variant="tonal" density="compact" class="mb-4">{{ formError }}</v-alert>
          <v-form v-model="formValid" @submit.prevent="save">
            <v-text-field v-model="form.name" :label="t('categories.nameLabel')" :rules="[(v: string) => !!v?.trim() || t('validation.required'), (v: string) => v.length <= 255 || t('categories.nameRule')]" autofocus class="mb-2" />
            <v-autocomplete
              v-model="form.parentId"
              :items="parentOptions"
              item-title="title"
              item-value="value"
              :label="t('categories.inside')"
              :hint="t('categories.insideHint')"
              persistent-hint
              clearable
              class="mb-2"
            />
            <v-textarea v-model="form.description" :label="t('categories.description')" rows="2" auto-grow counter="2000" class="mb-2" />
            <v-switch v-model="form.isActive" color="primary" :label="t('categories.activeLabel')" hide-details />
          </v-form>
        </v-card-text>
        <v-card-actions class="px-6 pb-5">
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="dialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="!formValid" @click="save">{{ editing ? t('common.saveChanges') : t('categories.add') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="deleteDialog" max-width="480">
      <v-card v-if="toDelete">
        <v-card-title class="pt-5 px-6"><h2 class="skz-card-title">{{ t('categories.deleteTitle', { name: toDelete.name }) }}</h2></v-card-title>
        <v-card-text class="px-6">
          <template v-if="toDelete.productCount || toDelete.childCount">
            {{ t('categories.inUse', { products: toDelete.productCount, children: toDelete.childCount }) }}
          </template>
          <template v-else>{{ t('categories.deleteSafe') }}</template>
        </v-card-text>
        <v-card-actions class="px-6 pb-5">
          <v-spacer />
          <v-btn variant="text" @click="deleteDialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn v-if="toDelete.productCount || toDelete.childCount" color="primary" :loading="saving" @click="deactivate(toDelete)">{{ t('categories.makeInactive') }}</v-btn>
          <v-btn v-else color="error" :loading="saving" @click="remove(toDelete)">{{ t('categories.deleteButton') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useToast } from 'vue-toastification'
import PageHeader from '@/components/PageHeader.vue'
import { useI18n } from 'vue-i18n'
import { api, errorMessage } from '@/api/client'
import type { ProductCategory } from '@/api/types'
import { formatNumber } from '@/utils/format'
import { categoryTree } from '@/utils/categories'

const MAX_DEPTH = 3
const toast = useToast()
const { t } = useI18n()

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
    loadError.value = errorMessage(e, t('categories.loadFailed'))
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
      toast.success(t('categories.saved', { name: body.name }))
    } else {
      await api.post('/categories', body)
      toast.success(t('categories.added', { name: body.name }))
    }
    dialog.value = false
    await load()
  } catch (e) {
    formError.value = errorMessage(e, t('categories.saveFailed'))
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
    toast.success(t('categories.deleted', { name: c.name }))
    deleteDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e, t('categories.deleteFailed')))
  } finally {
    saving.value = false
  }
}

async function deactivate(c: ProductCategory) {
  saving.value = true
  try {
    await api.put(`/categories/${c.id}`, { isActive: false })
    toast.success(t('categories.nowInactive', { name: c.name }))
    deleteDialog.value = false
    await load()
  } catch (e) {
    toast.error(errorMessage(e, t('categories.changeFailed')))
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
