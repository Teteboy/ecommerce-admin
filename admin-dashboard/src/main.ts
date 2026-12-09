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
          // SCHEMACKOZO brand (see src/brand.ts)
          primary: BRAND.colors.deepBlue,
          secondary: BRAND.colors.graphite,
          accent: BRAND.colors.electricBlue,
          'brand-blue': BRAND.colors.electricBlue,
          'brand-red': BRAND.colors.red,
          error: '#D32F2F',
          info: BRAND.colors.skyBlue,
          success: '#10b981',
          warning: '#f59e0b',
          background: '#f8fafc',
          surface: '#ffffff',
          'surface-variant': '#f1f5f9',
          'on-surface-variant': '#475569',
        },
      },
    },
  },
  defaults: {
    VBtn: {
      variant: 'flat',
      rounded: 'lg',
      fontWeight: '600',
      letterSpacing: '0.025em',
    },
    VCard: {
      rounded: 'xl',
      elevation: 0,
      border: '1px solid rgb(var(--v-theme-surface-variant))',
    },
    VTextField: {
      variant: 'outlined',
      rounded: 'lg',
      density: 'comfortable',
    },
    VTextarea: {
      variant: 'outlined',
      rounded: 'lg',
      density: 'comfortable',
    },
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