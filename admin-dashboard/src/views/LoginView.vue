<template>
  <div class="skz-login">
    <section class="skz-login__brand" aria-label="SCHEMACKOZO">
      <NetworkPattern :width="640" :height="900" :count="70" :seed="11" line-color="rgba(255,255,255,0.12)" node-color="rgba(255,255,255,0.28)" />
      <div class="skz-login__brand-inner">
        <span class="skz-login__logo">
          <img :src="BRAND.logo" :alt="`${BRAND.company} logo`" width="112" height="112" />
        </span>
        <div>
          <h1 class="skz-login__product">{{ BRAND.product }}</h1>
          <p class="skz-login__lede">
            Orders, catalogue, stock and customers for your store — with a secure API your AI agents can work through.
          </p>
        </div>
        <a :href="BRAND.website" target="_blank" rel="noopener" class="skz-login__site">{{ BRAND.websiteLabel }}</a>
      </div>
    </section>

    <section class="skz-login__panel">
      <div class="skz-login__form">
        <img :src="BRAND.logoSmall" alt="" width="56" height="56" class="skz-login__mobile-logo" />
        <h2 class="skz-login__title">Sign in</h2>
        <p class="skz-login__hint">Use the account your store administrator created for you.</p>

        <v-alert v-if="expired" type="info" variant="tonal" density="compact" class="mb-4">
          Your session has ended. Sign in again to continue.
        </v-alert>
        <v-alert v-if="errorText" type="error" variant="tonal" density="compact" class="mb-4">
          {{ errorText }}
        </v-alert>

        <v-form v-model="valid" @submit.prevent="submit">
          <v-text-field
            v-model="form.email"
            label="Email"
            type="email"
            autocomplete="username"
            :rules="emailRules"
            required
            class="mb-2"
            :disabled="authStore.isLoading"
          />
          <v-text-field
            v-model="form.password"
            label="Password"
            :type="showPassword ? 'text' : 'password'"
            autocomplete="current-password"
            :append-inner-icon="showPassword ? 'mdi-eye-off-outline' : 'mdi-eye-outline'"
            :rules="passwordRules"
            required
            class="mb-4"
            :disabled="authStore.isLoading"
            @click:append-inner="showPassword = !showPassword"
          />
          <v-btn
            type="submit"
            color="primary"
            size="large"
            block
            :loading="authStore.isLoading"
            :disabled="!valid || authStore.isLoading"
          >
            Sign in
          </v-btn>
        </v-form>

        <p class="skz-login__help">Forgot your password? An administrator of this store can reset it.</p>
        <p class="skz-login__legal">© {{ year }} {{ BRAND.company }}</p>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { errorMessage } from '@/api/client'
import { BRAND } from '@/brand'
import NetworkPattern from '@/components/NetworkPattern.vue'

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()

const form = reactive({ email: '', password: '' })
const valid = ref(false)
const showPassword = ref(false)
const errorText = ref('')
const expired = ref(route.query.expired === '1')
const year = new Date().getFullYear()

const emailRules = [(v: string) => !!v || 'Email is required', (v: string) => /.+@.+\..+/.test(v) || 'Enter a valid email']
const passwordRules = [(v: string) => !!v || 'Password is required']

async function submit() {
  errorText.value = ''
  expired.value = false
  try {
    const res = await authStore.login(form.email.trim(), form.password)
    form.password = ''
    if (res.mustChangePassword) return router.replace('/change-password')
    const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/') && !route.query.redirect.startsWith('//') ? route.query.redirect : '/'
    router.replace(redirect)
  } catch (e) {
    errorText.value = errorMessage(e, 'Sign-in failed')
  }
}
</script>

<style scoped>
.skz-login {
  display: grid;
  grid-template-columns: minmax(380px, 5fr) 7fr;
  min-height: 100vh;
  background: var(--skz-surface);
}

/* Brand panel: the same deep-blue network as the sidebar, so sign-in and app read as one product. */
.skz-login__brand {
  position: relative;
  overflow: hidden;
  background: linear-gradient(160deg, var(--skz-deep) 0%, var(--skz-deep-2) 100%);
  color: #fff;
}
.skz-login__brand-inner {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 48px;
  height: 100%;
  padding: 56px 56px 40px;
}
.skz-login__logo {
  display: inline-grid;
  place-items: center;
  width: 136px;
  height: 136px;
  background: #fff;
  border-radius: 20px;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.28);
}
.skz-login__logo img {
  border-radius: 12px;
}
.skz-login__product {
  margin: 0 0 16px;
  font-size: clamp(2rem, 3.2vw, 2.75rem);
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.02em;
}
.skz-login__lede {
  max-width: 34ch;
  margin: 0;
  font-size: 1.0625rem;
  line-height: 1.55;
  color: rgba(255, 255, 255, 0.78);
}
.skz-login__site {
  align-self: flex-start;
  color: rgba(255, 255, 255, 0.7);
  font-size: 0.875rem;
  text-decoration: none;
  border-bottom: 1px solid rgba(255, 255, 255, 0.3);
}
.skz-login__site:hover {
  color: #fff;
}

.skz-login__panel {
  display: grid;
  place-items: center;
  padding: 48px 24px;
}
.skz-login__form {
  width: 100%;
  max-width: 400px;
}
.skz-login__mobile-logo {
  display: none;
  margin-bottom: 20px;
  border-radius: 12px;
}
.skz-login__title {
  margin: 0 0 6px;
  font-size: 1.75rem;
  font-weight: 600;
  color: var(--skz-ink);
}
.skz-login__hint {
  margin: 0 0 28px;
  color: var(--skz-ink-2);
}
.skz-login__help {
  margin: 20px 0 0;
  font-size: 0.875rem;
  color: var(--skz-ink-2);
}
.skz-login__legal {
  margin: 40px 0 0;
  font-size: 0.75rem;
  color: var(--skz-ink-3);
}

@media (max-width: 960px) {
  .skz-login {
    grid-template-columns: 1fr;
  }
  .skz-login__brand {
    display: none;
  }
  .skz-login__mobile-logo {
    display: block;
  }
  .skz-login__panel {
    place-items: start center;
    padding-top: 12vh;
  }
}
</style>
