<template>
  <div>
    <PageHeader
      :title="isEditing ? t('productForm.editTitle') : t('productForm.addTitle')"
      :subtitle="isEditing ? t('productForm.editSubtitle') : t('productForm.addSubtitle')"
      :back="{ to: '/products', label: t('productForm.back') }"
    />

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-6">{{ loadError }}</v-alert>

    <v-form v-model="valid" @submit.prevent="save">
      <v-row>
        <v-col cols="12" lg="8">
          <v-card class="dashboard-card pa-3 mb-6">
            <v-card-title class="pb-4"><h2 class="skz-card-title">{{ t('productForm.information') }}</h2></v-card-title>
            <v-card-text>
              <v-row>
                <v-col cols="12" md="6">
                  <v-text-field v-model="form.name" :label="t('productForm.name')" :rules="[required, maxLen(255)]" :disabled="busy" />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="form.sku" :label="t('productForm.sku')" :rules="[required, maxLen(100)]" :disabled="busy" />
                </v-col>
                <v-col cols="12" md="6">
                  <v-select v-model="form.categoryIds" :items="categories" item-title="name" item-value="id" :label="t('productForm.categories')" multiple chips closable-chips :disabled="busy" />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="form.price" :step="step" :label="t('productForm.price', { currency })" type="number" min="0" :rules="[required, nonNegative, fitsCurrency]" :disabled="busy" />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="form.comparePrice" :step="step" :label="t('productForm.comparePrice', { currency })" type="number" min="0" :rules="[optionalNonNegative, fitsCurrency]" :disabled="busy" />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="form.costPrice" :step="step" :label="t('productForm.costPrice', { currency })" type="number" min="0" :rules="[optionalNonNegative, fitsCurrency]" :hint="t('productForm.costHint')" persistent-hint :disabled="busy" />
                </v-col>
                <v-col cols="12">
                  <v-textarea v-model="form.shortDescription" :label="t('productForm.shortDescription')" rows="2" counter="500" :rules="[maxLen(500)]" :disabled="busy" />
                </v-col>
                <v-col cols="12">
                  <v-textarea v-model="form.description" :label="t('productForm.description')" rows="5" :disabled="busy" />
                </v-col>
              </v-row>
            </v-card-text>
          </v-card>

          <v-card class="dashboard-card pa-3">
            <v-card-title class="pb-4"><h2 class="skz-card-title">{{ t('productForm.additional') }}</h2></v-card-title>
            <v-card-text>
              <v-row>
                <v-col cols="12" md="6">
                  <v-text-field v-model="form.weight" :label="t('productForm.weight')" type="number" step="0.001" min="0" :rules="[optionalNonNegative]" :disabled="busy" />
                </v-col>
                <v-col cols="12" md="6">
                  <v-combobox v-model="form.tags" :label="t('productForm.tags')" multiple chips closable-chips :hint="t('productForm.tagsHint')" :disabled="busy" />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="form.seoTitle" :label="t('productForm.seoTitle')" counter="255" :rules="[maxLen(255)]" :disabled="busy" />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="form.seoDescription" :label="t('productForm.seoDescription')" counter="500" :rules="[maxLen(500)]" :disabled="busy" />
                </v-col>
              </v-row>
            </v-card-text>
          </v-card>
        </v-col>

        <v-col cols="12" lg="4">
          <v-card class="dashboard-card pa-3 mb-6">
            <v-card-title class="pb-4"><h2 class="skz-card-title">{{ t('productForm.stockStatus') }}</h2></v-card-title>
            <v-card-text>
              <v-text-field
                v-model="form.stockQuantity"
                :label="isEditing ? t('productForm.stockQuantity') : t('productForm.openingStock')"
                type="number"
                min="0"
                step="1"
                :rules="[wholeNonNegative]"
                :hint="isEditing ? t('productForm.stockHintEdit') : t('productForm.stockHintNew')"
                persistent-hint
                :disabled="busy"
                class="mb-4"
              />
              <v-text-field v-model="form.lowStockThreshold" :label="t('productForm.lowStock')" type="number" min="0" step="1" :rules="[wholeNonNegative]" :disabled="busy" class="mb-2" />
              <v-switch v-model="form.isActive" color="success" :label="t('productForm.active')" hide-details :disabled="busy" />
              <v-switch v-model="form.isFeatured" color="primary" :label="t('productForm.featured')" hide-details :disabled="busy" />
            </v-card-text>
          </v-card>

          <v-card class="dashboard-card pa-3 mb-6">
            <v-card-title class="pb-4"><h2 class="skz-card-title">{{ t('productForm.images') }}</h2></v-card-title>
            <v-card-text>
              <div v-if="existingImages.length" class="d-flex flex-wrap ga-2 mb-4">
                <v-badge v-for="img in existingImages" :key="img.id" :model-value="img.isPrimary" :content="t('productForm.main')" color="primary" location="top start">
                  <v-img :src="img.url" width="72" height="72" cover class="rounded" />
                </v-badge>
              </div>
              <v-file-input
                v-model="newImages"
                :label="t('productForm.addImages')"
                accept="image/jpeg,image/png,image/gif,image/webp"
                multiple
                show-size
                prepend-icon="mdi-camera"
                :hint="t('productForm.imagesHint')"
                persistent-hint
                :disabled="busy"
              />
            </v-card-text>
          </v-card>

          <v-btn type="submit" color="primary" size="large" block :loading="busy" :disabled="!valid">
            {{ isEditing ? t('common.saveChanges') : t('productForm.create') }}
          </v-btn>
          <v-btn variant="text" block class="mt-2" to="/products" :disabled="busy">{{ t('common.cancel') }}</v-btn>
        </v-col>
      </v-row>
    </v-form>
  </div>
</template>

<script setup lang="ts">
import { priceStep } from '@/utils/regions'
import { categoryTree } from '@/utils/categories'
import PageHeader from '@/components/PageHeader.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from 'vue-toastification'
import { api, errorMessage } from '@/api/client'
import type { Category, Product, ProductCategory } from '@/api/types'
import { useBusinessStore } from '@/stores/business'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const business = useBusinessStore()

const productId = computed(() => (route.params.id as string | undefined) ?? null)
const isEditing = computed(() => !!productId.value)
const currency = computed(() => business.settings?.currency ?? '')
const step = computed(() => priceStep(currency.value))
// Matches the server rule: no more decimals than the currency has (whole francs for XAF).
const fitsCurrency = (v: string | number) => {
  if (v === '' || v === null || v === undefined) return true
  const d = business.settings?.currencyDecimals ?? 2
  const scaled = Number(v) * 10 ** d
  return Math.abs(scaled - Math.round(scaled)) < 1e-6 || (d === 0 ? t('validation.wholeCurrency', { currency: currency.value }) : t('validation.decimals', { n: d }))
}

const valid = ref(false)
const busy = ref(false)
const loadError = ref('')
const categories = ref<Category[]>([])
const existingImages = ref<{ id: string; url: string; isPrimary: boolean }[]>([])
const newImages = ref<File[]>([])
const originalStock = ref<number | null>(null)

const form = reactive({
  name: '',
  sku: '',
  categoryIds: [] as string[],
  price: '' as string | number,
  comparePrice: '' as string | number,
  costPrice: '' as string | number,
  shortDescription: '',
  description: '',
  stockQuantity: 0 as string | number,
  lowStockThreshold: 10 as string | number,
  isActive: true,
  isFeatured: false,
  weight: '' as string | number,
  tags: [] as string[],
  seoTitle: '',
  seoDescription: '',
})

const required = (v: unknown) => (v !== '' && v !== null && v !== undefined) || t('validation.required')
const maxLen = (n: number) => (v: string) => !v || v.length <= n || t('validation.max', { n })
const nonNegative = (v: unknown) => (v !== '' && Number(v) >= 0) || t('validation.nonNegative')
const optionalNonNegative = (v: unknown) => v === '' || v === null || Number(v) >= 0 || t('validation.nonNegative')
const wholeNonNegative = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) >= 0) || t('validation.wholeNumber')

const numOrNull = (v: string | number) => (v === '' || v === null ? null : Number(v))
const textOrNull = (v: string) => (v.trim() ? v.trim() : null)

function payload() {
  const body: Record<string, unknown> = {
    name: form.name.trim(),
    sku: form.sku.trim(),
    categoryIds: form.categoryIds,
    price: Number(form.price),
    comparePrice: numOrNull(form.comparePrice),
    costPrice: numOrNull(form.costPrice),
    shortDescription: textOrNull(form.shortDescription),
    description: textOrNull(form.description),
    lowStockThreshold: Number(form.lowStockThreshold),
    isActive: form.isActive,
    isFeatured: form.isFeatured,
    weight: numOrNull(form.weight),
    tags: form.tags.map((t) => t.trim()).filter(Boolean),
    seoTitle: textOrNull(form.seoTitle),
    seoDescription: textOrNull(form.seoDescription),
  }
  // Only send stock when it changed, so an unrelated edit never writes a stock entry.
  const stock = Number(form.stockQuantity)
  if (!isEditing.value ? stock > 0 : stock !== originalStock.value) body.stockQuantity = stock
  return body
}

async function load() {
  if (!productId.value) return
  const p = await api.get<Product>(`/products/${productId.value}`)
  Object.assign(form, {
    name: p.name,
    sku: p.sku,
    categoryIds: p.categories.map((c) => c.id),
    price: p.price,
    comparePrice: p.compare_price ?? '',
    costPrice: p.cost_price ?? '',
    shortDescription: p.short_description ?? '',
    description: p.description ?? '',
    stockQuantity: p.stock_quantity,
    lowStockThreshold: p.low_stock_threshold,
    isActive: p.is_active,
    isFeatured: p.is_featured,
    weight: p.weight ?? '',
    tags: p.tags ?? [],
    seoTitle: p.seo_title ?? '',
    seoDescription: p.seo_description ?? '',
  })
  originalStock.value = p.stock_quantity
  existingImages.value = p.images ?? []
}

async function save() {
  busy.value = true
  try {
    const res = isEditing.value
      ? await api.patch<Product>(`/products/${productId.value}`, payload())
      : await api.post<Product>('/products', payload())
    const id = res.data.id
    if (newImages.value.length) {
      const fd = new FormData()
      newImages.value.forEach((f) => fd.append('images', f))
      try {
        await api.upload(`/products/${id}/images`, fd)
      } catch (e) {
        toast.warning(t('productForm.imagesFailed', { error: errorMessage(e) }))
        return router.push(`/products/${id}/edit`)
      }
    }
    toast.success(isEditing.value ? t('productForm.updated') : t('productForm.created'))
    router.push('/products')
  } catch (e) {
    toast.error(errorMessage(e, t('productForm.saveFailed')))
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  busy.value = true
  try {
    await business.load()
    if (!isEditing.value) form.lowStockThreshold = business.settings?.defaultLowStockThreshold ?? form.lowStockThreshold
    categories.value = categoryTree(await api.get<ProductCategory[]>('/categories'), {}).map((r) => ({ ...r.category, name: `${'— '.repeat(r.depth)}${r.category.name}` }))
    await load()
  } catch (e) {
    loadError.value = errorMessage(e, t('productForm.loadFailed'))
  } finally {
    busy.value = false
  }
})
</script>
