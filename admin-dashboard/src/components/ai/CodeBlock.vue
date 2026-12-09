<template>
  <div class="skz-codeblock">
    <pre class="skz-code" :aria-label="label">{{ code }}</pre>
    <v-btn
      size="small"
      variant="flat"
      class="skz-codeblock__copy"
      :prepend-icon="copied ? 'mdi-check' : 'mdi-content-copy'"
      :aria-label="`Copy ${label}`"
      @click="copy"
    >
      {{ copied ? 'Copied' : 'Copy' }}
    </v-btn>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useToast } from 'vue-toastification'
import { copyText } from '@/utils/clipboard'

const props = withDefaults(defineProps<{ code: string; label?: string }>(), { label: 'code' })
const copied = ref(false)
const toast = useToast()

async function copy() {
  if (await copyText(props.code)) {
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } else {
    toast.error('Copying is blocked in this browser. Select the text and copy it by hand.')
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
