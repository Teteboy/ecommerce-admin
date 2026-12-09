<template>
  <v-dialog :model-value="modelValue" max-width="760" scrollable :persistent="saving" @update:model-value="emit('update:modelValue', $event)">
    <v-card>
      <v-card-title class="pt-5 px-6">
        <h2 class="skz-card-title">{{ t('ai.create.title') }}</h2>
        <p class="skz-card-subtitle">{{ t('ai.create.subtitle') }}</p>
      </v-card-title>

      <v-card-text class="px-6">
        <v-alert v-if="errorText" type="error" variant="tonal" density="compact" class="mb-4">{{ errorText }}</v-alert>

        <v-form ref="formRef" v-model="valid" @submit.prevent="submit">
          <v-text-field
            v-model="name"
            :label="t('ai.create.name')"
            :hint="t('ai.create.nameHint')"
            persistent-hint
            :rules="[(v: string) => !!v.trim() || t('ai.create.nameRequired'), (v: string) => v.trim().length <= 100 || t('validation.max', { n: 100 })]"
            class="mb-5"
            autofocus
          />

          <h3 class="skz-section-title">{{ t('ai.create.permissions') }}</h3>
          <p class="skz-section-hint">{{ t('ai.create.presetsHint') }}</p>
          <div class="skz-presets mb-4" role="group" :aria-label="t('ai.create.presetsLabel')">
            <button
              v-for="p in SCOPE_PRESETS"
              :key="p.id"
              type="button"
              class="skz-preset"
              :class="{ 'skz-preset--on': matchesPreset(p.scopes) }"
              :aria-pressed="matchesPreset(p.scopes)"
              @click="applyPreset(p.scopes)"
            >
              <span class="skz-preset__label">{{ presetText(p).label }}</span>
              <span class="skz-preset__text">{{ presetText(p).description }}</span>
            </button>
          </div>

          <div class="skz-scopes">
            <fieldset v-for="g in groups" :key="g.resource" class="skz-scopes__group">
              <legend>{{ g.label }}</legend>
              <v-checkbox
                v-for="s in g.scopes"
                :key="s.scope"
                v-model="selected"
                :value="s.scope"
                density="compact"
                hide-details
                color="primary"
              >
                <template #label>
                  <span class="skz-scope">
                    <span class="skz-scope__name skz-code">{{ s.scope }}</span>
                    <span class="skz-scope__desc">{{ scopeDescription(s) }}</span>
                    <span v-if="isSensitiveScope(s)" class="skz-scope__flag">{{ s.readOnly ? t('ai.create.sensitive') : t('ai.create.canChange') }}</span>
                  </span>
                </template>
              </v-checkbox>
            </fieldset>
          </div>
          <p v-if="!selected.length" class="text-error text-body-2 mt-2">{{ t('ai.create.chooseOne') }}</p>

          <h3 class="skz-section-title mt-6">{{ t('ai.create.restrictions') }}</h3>
          <v-row>
            <v-col cols="12" sm="6">
              <v-select v-model="expiryDays" :items="expiryOptions" :label="t('ai.create.expires')" hide-details="auto" />
            </v-col>
            <v-col v-if="expiryDays === -1" cols="12" sm="6">
              <v-text-field
                v-model="customDate"
                type="date"
                :label="t('ai.create.expiryDate')"
                :min="tomorrow"
                :rules="[(v: string) => !!v || t('ai.create.chooseDate'), (v: string) => v >= tomorrow || t('ai.create.futureDate')]"
              />
            </v-col>
          </v-row>
          <v-textarea
            v-model="ipText"
            :label="t('ai.create.ips')"
            rows="2"
            auto-grow
            class="mt-4"
            :error-messages="ipCheck.invalid.length ? t('ai.create.ipsInvalid', { list: ipCheck.invalid.join(', ') }) : []"
            :hint="t('ai.create.ipsHint')"
            persistent-hint
          />
        </v-form>
      </v-card-text>

      <v-card-actions class="px-6 pb-5">
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="emit('update:modelValue', false)">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" :loading="saving" :disabled="!canSubmit" @click="submit">{{ t('ai.create.submit') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { api, errorMessage } from '@/api/client'
import { useI18n } from 'vue-i18n'
import {
  expiryFromDays,
  groupScopes,
  isSensitiveScope,
  parseIpList,
  presetText,
  SCOPE_PRESETS,
  scopeDescription,
  type ApiKeyRecord,
  type ScopeInfo,
} from '@/utils/aiIntegration'

const props = defineProps<{ modelValue: boolean; scopes: ScopeInfo[] }>()
const emit = defineEmits<{ 'update:modelValue': [boolean]; created: [{ key: string; apiKey: ApiKeyRecord }] }>()

const { t } = useI18n()
const formRef = ref()
const valid = ref(false)
const saving = ref(false)
const errorText = ref('')
const name = ref('')
const selected = ref<string[]>([])
const expiryDays = ref<number | null>(90)
const customDate = ref('')
const ipText = ref('')

const expiryOptions = computed(() => [
  { title: t('ai.expiry.30'), value: 30 },
  { title: t('ai.expiry.90'), value: 90 },
  { title: t('ai.expiry.182'), value: 182 },
  { title: t('ai.expiry.365'), value: 365 },
  { title: t('ai.expiry.custom'), value: -1 },
  { title: t('ai.expiry.never'), value: null },
])

const tomorrow = (() => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return d.toISOString().slice(0, 10)
})()

const groups = computed(() => groupScopes(props.scopes))
const known = computed(() => new Set(props.scopes.map((s) => s.scope)))
const ipCheck = computed(() => parseIpList(ipText.value))
const canSubmit = computed(() => valid.value && selected.value.length > 0 && !ipCheck.value.invalid.length && !saving.value)

const matchesPreset = (scopes: string[]) =>
  scopes.length === selected.value.length && scopes.every((s) => selected.value.includes(s))
const applyPreset = (scopes: string[]) => {
  selected.value = scopes.filter((s) => known.value.has(s))
}

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    name.value = ''
    selected.value = []
    expiryDays.value = 90
    customDate.value = ''
    ipText.value = ''
    errorText.value = ''
    formRef.value?.resetValidation?.()
  },
)

function expiresAt(): string | null {
  if (expiryDays.value === -1) return customDate.value ? new Date(`${customDate.value}T23:59:59`).toISOString() : null
  return expiryFromDays(expiryDays.value)
}

async function submit() {
  if (!canSubmit.value) return
  saving.value = true
  errorText.value = ''
  try {
    const res = await api.post<{ key: string; apiKey: ApiKeyRecord }>('/ai-keys', {
      name: name.value.trim(),
      scopes: selected.value,
      expiresAt: expiresAt(),
      allowedIps: ipCheck.value.entries.length ? ipCheck.value.entries : null,
    })
    emit('created', res.data)
    emit('update:modelValue', false)
  } catch (e) {
    errorText.value = errorMessage(e, t('ai.create.failed'))
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.skz-section-title {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--skz-ink);
}
.skz-section-hint {
  margin: 2px 0 12px;
  font-size: 0.8125rem;
  color: var(--skz-ink-2);
}
.skz-presets {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 8px;
}
.skz-preset {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  text-align: left;
  background: var(--skz-surface);
  border: 1px solid var(--skz-hairline-strong);
  border-radius: var(--skz-radius-sm);
  cursor: pointer;
  font: inherit;
}
.skz-preset:hover {
  border-color: var(--skz-action);
}
.skz-preset--on {
  border-color: var(--skz-action);
  background: rgba(0, 102, 184, 0.06);
  box-shadow: inset 0 0 0 1px var(--skz-action);
}
.skz-preset__label {
  font-weight: 600;
  font-size: 0.875rem;
  color: var(--skz-ink);
}
.skz-preset__text {
  font-size: 0.8125rem;
  color: var(--skz-ink-2);
  line-height: 1.4;
}
.skz-scopes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 4px 24px;
}
.skz-scopes__group {
  border: none;
  margin: 0 0 8px;
  padding: 0;
}
.skz-scopes__group legend {
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--skz-ink-2);
  padding: 8px 0 2px;
}
.skz-scope {
  display: flex;
  flex-direction: column;
  padding: 4px 0;
  line-height: 1.35;
}
.skz-scope__name {
  color: var(--skz-ink);
}
.skz-scope__desc {
  font-size: 0.8125rem;
  color: var(--skz-ink-2);
}
.skz-scope__flag {
  margin-top: 2px;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--skz-warn);
}
</style>
