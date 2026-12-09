<template>
  <v-row justify="center">
    <v-col cols="12" sm="10" md="7" lg="5">
      <v-card class="pa-4">
        <v-card-title class="text-h5 font-weight-bold">Change password</v-card-title>
        <v-card-subtitle v-if="authStore.mustChangePassword" class="text-wrap">
          You must choose a new password before you can continue.
        </v-card-subtitle>
        <v-card-text>
          <v-alert v-if="errorText" type="error" variant="tonal" density="compact" class="mb-4">{{ errorText }}</v-alert>
          <v-form v-model="valid" @submit.prevent="submit">
            <v-text-field v-model="current" label="Current password" type="password" autocomplete="current-password" :rules="[required]" class="mb-2" />
            <v-text-field
              v-model="next"
              label="New password"
              type="password"
              autocomplete="new-password"
              :rules="[required, (v: string) => v.length >= 12 || 'At least 12 characters']"
              hint="At least 12 characters. A short sentence is easy to remember and hard to guess."
              persistent-hint
              class="mb-4"
            />
            <v-text-field
              v-model="confirm"
              label="Repeat new password"
              type="password"
              autocomplete="new-password"
              :rules="[required, (v: string) => v === next || 'Passwords do not match']"
              class="mb-2"
            />
            <p class="text-caption text-medium-emphasis mb-4">Changing your password signs you out on every other device.</p>
            <v-btn type="submit" color="primary" block :loading="saving" :disabled="!valid">Change password</v-btn>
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

const authStore = useAuthStore()
const router = useRouter()
const toast = useToast()
const valid = ref(false)
const saving = ref(false)
const current = ref('')
const next = ref('')
const confirm = ref('')
const errorText = ref('')
const required = (v: string) => !!v || 'Required'

async function submit() {
  errorText.value = ''
  saving.value = true
  try {
    await authStore.changePassword(current.value, next.value)
    current.value = next.value = confirm.value = ''
    toast.success('Password changed')
    router.replace('/')
  } catch (e) {
    errorText.value = errorMessage(e, 'Could not change the password')
  } finally {
    saving.value = false
  }
}
</script>
