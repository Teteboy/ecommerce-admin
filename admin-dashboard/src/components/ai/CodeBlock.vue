<template>
  <div class="skz-codeblock">
    <pre class="skz-code" :aria-label="label ?? t('ai.code.default')">{{ code }}</pre>
    <v-btn
      size="small"
      variant="flat"
      class="skz-codeblock__copy"
      :prepend-icon="copied ? 'mdi-check' : 'mdi-content-copy'"
      :aria-label="t('ai.code.copyLabel', { label: label ?? t('ai.code.default') })"
      @click="copy"
    >
      {{ copied ? t('common.copied') : t('common.copy') }}
    </v-btn>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useToast } from 'vue-toastification'
import { useI18n } from 'vue-i18n'
import { copyText } from '@/utils/clipboard'

const props = defineProps<{ code: string; label?: string }>()
const { t } = useI18n()
const copied = ref(false)
const toast = useToast()

async function copy() {
  if (await copyText(props.code)) {
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } else {
    toast.error(t('ai.code.blocked'))
  }
}
</script>

<style scoped>
.skz-codeblock {
  position: relative;
}
.skz-codeblock pre {
  padding-right: 96px;
}
.skz-codeblock__copy {
  position: absolute;
  top: 8px;
  right: 8px;
  background: rgba(255, 255, 255, 0.12) !important;
  color: #fff !important;
}
</style>
