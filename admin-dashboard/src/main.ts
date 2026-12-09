import { createApp, watch } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import Toast from 'vue-toastification'
import 'vue-toastification/dist/index.css'

// Vuetify
import 'vuetify/styles'
import '@mdi/font/css/materialdesignicons.css'
import { vuetify } from './plugins/vuetify'
import { i18n, applyLocale, initialLocale } from './i18n'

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

function setTitle(titleKey: unknown) {
  const title = titleKey ? i18n.global.t(titleKey as string) : ''
  document.title = title ? `${title} · ${BRAND.company} ${BRAND.product}` : `${BRAND.company} ${BRAND.product}`
}
router.afterEach((to) => setTitle(to.meta.titleKey))
// The tab title follows a language change too (menu choice, or the store default once loaded).
watch(i18n.global.locale, () => setTitle(router.currentRoute.value.meta.titleKey))

const app = createApp(App)

app.use(createPinia())
app.use(router)
app.use(vuetify)
app.use(i18n)
applyLocale(initialLocale())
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