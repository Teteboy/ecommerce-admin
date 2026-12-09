<template>
  <v-row justify="center">
    <v-col cols="12" sm="10" md="7" lg="5">
      <v-card class="pa-4">
        <v-card-title class="text-h5 font-weight-bold">{{ t('password.title') }}</v-card-title>
        <v-card-subtitle v-if="authStore.mustChangePassword" class="text-wrap">
          {{ t('password.mustChange') }}
        </v-card-subtitle>
        <v-card-text>
          <v-alert v-if="errorText" type="error" variant="tonal" density="compact" class="mb-4">{{ errorText }}</v-alert>
          <v-form v-model="valid" @submit.prevent="submit">
            <v-text-field v-model="current" :label="t('password.current')" type="password" autocomplete="current-password" :rules="[required]" class="mb-2" />
            <v-text-field
              v-model="next"
              :label="t('password.new')"
              type="password"
              autocomplete="new-password"
              :rules="[required, (v: string) => v.length >= 12 || t('password.min')]"
              :hint="t('password.hint')"
              persistent-hint
              class="mb-4"
            />
            <v-text-field
              v-model="confirm"
              :label="t('password.repeat')"
              type="password"
              autocomplete="new-password"
              :rules="[required, (v: string) => v === next || t('password.mismatch')]"
              class="mb-2"
            />
            <p class="text-caption text-medium-emphasis mb-4">{{ t('password.signsOut') }}</p>
            <v-btn type="submit" color="primary" block :loading="saving" :disabled="!valid">{{ t('password.submit') }}</v-btn>
          </v-form>
        </v-card-text>
      </v-card>
    </v-col>
  </v-row>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from 'vue-toastification'
import { useAuthStore } from '@/stores/auth'
import { errorMessage } from '@/api/client'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const authStore = useAuthStore()
const router = useRouter()
const toast = useToast()
const valid = ref(false)
const saving = ref(false)
const current = ref('')
const next = ref('')
const confirm = ref('')
const errorText = ref('')
const required = (v: string) => !!v || t('validation.required')

async function submit() {
  errorText.value = ''
  saving.value = true
  try {
    await authStore.changePassword(current.value, next.value)
    current.value = next.value = confirm.value = ''
    toast.success(t('password.changed'))
    router.replace('/')
  } catch (e) {
    errorText.value = errorMessage(e, t('password.failed'))
  } finally {
    saving.value = false
  }
}
</script>
