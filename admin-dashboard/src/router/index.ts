import type { RouteRecordRaw } from 'vue-router'
import type { Role } from '@/api/types'

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
    /** Minimum role. The backend enforces the same rule; this only avoids showing pages that would fail. */
    role?: Role
    /** i18n key of the page title (titles.*) */
    titleKey?: string
  }
}

const routes: RouteRecordRaw[] = [
  { path: '/login', name: 'Login', component: () => import('@/views/LoginView.vue'), meta: { requiresAuth: false, titleKey: 'titles.signIn' } },
  {
    path: '/',
    component: () => import('@/layouts/AdminLayout.vue'),
    meta: { requiresAuth: true },
    children: [
      { path: '', name: 'Dashboard', component: () => import('@/views/DashboardView.vue'), meta: { role: 'manager', titleKey: 'titles.dashboard' } },
      { path: 'products', name: 'Products', component: () => import('@/views/ProductsView.vue'), meta: { role: 'manager', titleKey: 'titles.products' } },
      { path: 'products/create', name: 'CreateProduct', component: () => import('@/views/ProductFormView.vue'), meta: { role: 'manager', titleKey: 'titles.newProduct' } },
      { path: 'products/:id/edit', name: 'EditProduct', component: () => import('@/views/ProductFormView.vue'), props: true, meta: { role: 'manager', titleKey: 'titles.editProduct' } },
      { path: 'orders', name: 'Orders', component: () => import('@/views/OrdersView.vue'), meta: { role: 'manager', titleKey: 'titles.orders' } },
      { path: 'orders/:id', name: 'OrderDetail', component: () => import('@/views/OrderDetailView.vue'), props: true, meta: { role: 'manager', titleKey: 'titles.order' } },
      { path: 'customers', name: 'Customers', component: () => import('@/views/CustomersView.vue'), meta: { role: 'manager', titleKey: 'titles.customers' } },
      { path: 'inventory', name: 'Inventory', component: () => import('@/views/InventoryView.vue'), meta: { role: 'manager', titleKey: 'titles.inventory' } },
      { path: 'analytics', name: 'Analytics', component: () => import('@/views/AnalyticsView.vue'), meta: { role: 'manager', titleKey: 'titles.analytics' } },
      { path: 'categories', name: 'Categories', component: () => import('@/views/CategoriesView.vue'), meta: { role: 'manager', titleKey: 'titles.categories' } },
      { path: 'ai-integration', name: 'AiIntegration', component: () => import('@/views/AiIntegrationView.vue'), meta: { role: 'admin', titleKey: 'titles.aiIntegration' } },
      { path: 'users', name: 'Users', component: () => import('@/views/UsersView.vue'), meta: { role: 'admin', titleKey: 'titles.users' } },
      { path: 'settings', name: 'Settings', component: () => import('@/views/SettingsView.vue'), meta: { role: 'admin', titleKey: 'titles.settings' } },
      { path: 'change-password', name: 'ChangePassword', component: () => import('@/views/ChangePasswordView.vue'), meta: { titleKey: 'titles.changePassword' } },
    ],
  },
  { path: '/:pathMatch(.*)*', name: 'NotFound', component: () => import('@/views/NotFoundView.vue'), meta: { titleKey: 'titles.notFound' } },
]

export default routes
