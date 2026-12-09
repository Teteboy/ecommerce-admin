import type { RouteRecordRaw } from 'vue-router'
import type { Role } from '@/api/types'

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
    /** Minimum role. The backend enforces the same rule; this only avoids showing pages that would fail. */
    role?: Role
    title?: string
  }
}

const routes: RouteRecordRaw[] = [
  { path: '/login', name: 'Login', component: () => import('@/views/LoginView.vue'), meta: { requiresAuth: false, title: 'Sign in' } },
  {
    path: '/',
    component: () => import('@/layouts/AdminLayout.vue'),
    meta: { requiresAuth: true },
    children: [
      { path: '', name: 'Dashboard', component: () => import('@/views/DashboardView.vue'), meta: { role: 'manager', title: 'Dashboard' } },
      { path: 'products', name: 'Products', component: () => import('@/views/ProductsView.vue'), meta: { role: 'manager', title: 'Products' } },
      { path: 'products/create', name: 'CreateProduct', component: () => import('@/views/ProductFormView.vue'), meta: { role: 'manager', title: 'New product' } },
      { path: 'products/:id/edit', name: 'EditProduct', component: () => import('@/views/ProductFormView.vue'), props: true, meta: { role: 'manager', title: 'Edit product' } },
      { path: 'orders', name: 'Orders', component: () => import('@/views/OrdersView.vue'), meta: { role: 'manager', title: 'Orders' } },
      { path: 'orders/:id', name: 'OrderDetail', component: () => import('@/views/OrderDetailView.vue'), props: true, meta: { role: 'manager', title: 'Order' } },
      { path: 'customers', name: 'Customers', component: () => import('@/views/CustomersView.vue'), meta: { role: 'manager', title: 'Customers' } },
      { path: 'inventory', name: 'Inventory', component: () => import('@/views/InventoryView.vue'), meta: { role: 'manager', title: 'Inventory' } },
      { path: 'analytics', name: 'Analytics', component: () => import('@/views/AnalyticsView.vue'), meta: { role: 'manager', title: 'Analytics' } },
      { path: 'categories', name: 'Categories', component: () => import('@/views/CategoriesView.vue'), meta: { role: 'manager', title: 'Categories' } },
      { path: 'ai-integration', name: 'AiIntegration', component: () => import('@/views/AiIntegrationView.vue'), meta: { role: 'admin', title: 'AI integration' } },
      { path: 'users', name: 'Users', component: () => import('@/views/UsersView.vue'), meta: { role: 'admin', title: 'Users' } },
      { path: 'settings', name: 'Settings', component: () => import('@/views/SettingsView.vue'), meta: { role: 'admin', title: 'Settings' } },
      { path: 'change-password', name: 'ChangePassword', component: () => import('@/views/ChangePasswordView.vue'), meta: { title: 'Change password' } },
    ],
  },
  { path: '/:pathMatch(.*)*', name: 'NotFound', component: () => import('@/views/NotFoundView.vue'), meta: { title: 'Not found' } },
]

export default routes
