<template>
  <!-- Persistent: the only way out is to confirm the key was stored, because it cannot be shown again. -->
  <v-dialog :model-value="!!secret" max-width="760" persistent>
    <v-card v-if="secret">
      <v-card-title class="pt-5 px-6">
        <h2 class="skz-card-title">{{ title }}</h2>
        <p class="skz-card-subtitle">{{ secret.apiKey.name }}</p>
      </v-card-title>
      <v-card-text class="px-6">
        <v-alert type="warning" variant="tonal" density="compact" class="mb-4">
          Copy this key now. It is shown only once: the server keeps a fingerprint of it, not the key itself.
        </v-alert>

        <CodeBlock :code="secret.key" label="API key" class="mb-3" />
        <p v-if="message" class="text-body-2 mb-4">{{ message }}</p>

        <p class="text-body-2 mb-2">Give the agent these two values as secrets or environment variables:</p>
        <CodeBlock :code="env" label="environment variables" class="mb-3" />
        <p class="text-caption text-medium-emphasis mb-4">
          Never paste the key into a chat, a prompt or a shared document. Anyone who has it can act on your store within its permissions.
        </p>

        <v-checkbox v-model="stored" color="primary" hide-details label="I have stored the key somewhere safe" />
      </v-card-text>
      <v-card-actions class="px-6 pb-5">
        <v-spacer />
        <v-btn color="primary" :disabled="!stored" @click="close">Done</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import CodeBlock from './CodeBlock.vue'
import { API_KEY_VAR, API_URL_VAR, type ApiKeyRecord } from '@/utils/aiIntegration'

const props = defineProps<{
  secret: { key: string; apiKey: ApiKeyRecord } | null
  baseUrl: string
  title?: string
  message?: string
}>()
const emit = defineEmits<{ close: [] }>()

const stored = ref(false)
watch(
  () => props.secret,
  () => (stored.value = false),
)

const title = computed(() => props.title ?? 'Your new API key')
// The key itself appears here so the administrator can copy both lines at once; it is never stored.
const env = computed(() => `${API_URL_VAR}=${props.baseUrl}\n${API_KEY_VAR}=${props.secret?.key ?? ''}`)

function close() {
  emit('close')
}
</script>
