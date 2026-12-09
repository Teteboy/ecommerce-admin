import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import Toast from 'vue-toastification'
import 'vue-toastification/dist/index.css'

// Vuetify
import 'vuetify/styles'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { aliases, mdi } from 'vuetify/iconsets/mdi'
import '@mdi/font/css/materialdesignicons.css'

import App from './App.vue'
import routes from './router'
import { useAuthStore } from './stores/auth'
import { BRAND } from './brand'
import './style.css'

const router = createRouter({
  history: createWebHistory(),
  routes
})

// Navigation guard. The API enforces every rule again; this only keeps the UI consistent.
router.beforeEach((to) => {
  const auth = useAuthStore()
  if (to.meta.requiresAuth !== false && to.matched.some((r) => r.meta.requiresAuth) && !auth.isAuthenticated) {
    return { path: '/login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : {} }
  }
  if (to.path === '/login' && auth.isAuthenticated) return '/'
  if (auth.isAuthenticated && auth.mustChangePassword && to.name !== 'ChangePassword') return '/change-password'
  const role = [...to.matched].reverse().find((r) => r.meta.role)?.meta.role
  if (role && !auth.hasPermission(role)) return '/'
  return true
})

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · ${BRAND.company} ${BRAND.product}` : `${BRAND.company} ${BRAND.product}`
})

const vuetify = createVuetify({
  components,
  directives,
  icons: {
    defaultSet: 'mdi',
    aliases,
    sets: {
      mdi,
    },
  },
  theme: {
    defaultTheme: 'light',
    themes: {
      light: {
        colors: {
          // SCHEMACKOZO brand (see src/brand.ts). Primary is the action blue: the brand electric
          // blue darkened to keep 4.5:1 contrast for white button text.
          primary: '#0066B8',
          secondary: BRAND.colors.deepBlue,
          accent: BRAND.colors.electricBlue,
          'brand-blue': BRAND.colors.electricBlue,
          'brand-deep': BRAND.colors.deepBlue,
          'brand-red': BRAND.colors.red,
          error: BRAND.colors.red,
          info: '#0077C8',
          success: '#1C8A5A',
          warning: '#B26A00',
          background: '#F6F8FB',
          surface: '#FFFFFF',
          'surface-variant': '#EEF1F6',
          'on-surface-variant': '#545B66',
        },
      },
    },
  },
  defaults: {
    VBtn: { variant: 'flat', rounded: 'lg', class: 'skz-btn' },
    VCard: { rounded: 'lg', elevation: 0, border: true },
    VTextField: { variant: 'outlined', rounded: 'lg', density: 'comfortable', color: 'primary' },
    VTextarea: { variant: 'outlined', rounded: 'lg', density: 'comfortable', color: 'primary' },
    VSelect: { variant: 'outlined', rounded: 'lg', density: 'comfortable', color: 'primary' },
    VAutocomplete: { variant: 'outlined', rounded: 'lg', density: 'comfortable', color: 'primary' },
    VChip: { rounded: 'md' },
    VDialog: { maxWidth: 640 },
  },
})

const app = createApp(App)

app.use(createPinia())
app.use(router)
app.use(vuetify)
app.use(Toast, {
  position: 'top-right',
  timeout: 5000,
  closeOnClick: true,
  pauseOnFocusLoss: true,
  pauseOnHover: true,
  draggable: true,
  draggablePercent: 0.6,
  showCloseButtonOnHover: false,
  hideProgressBar: false,
  closeButton: 'button',
  icon: true,
  rtl: false
})

app.mount('#app')