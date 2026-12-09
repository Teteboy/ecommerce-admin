<template>
  <v-app class="admin-layout">
    <v-navigation-drawer
      v-model="drawer"
      :permanent="$vuetify.display.mdAndUp"
      :temporary="$vuetify.display.smAndDown"
      class="admin-sidebar"
      width="280"
    >
      <v-list density="compact" class="pa-2">
        <div class="brand-header d-flex align-center px-2 py-3 mb-4">
          <v-avatar size="48" rounded="lg" class="mr-3 brand-mark">
            <v-img :src="BRAND.logoSmall" :alt="`${BRAND.company} logo`" eager />
          </v-avatar>
          <div class="overflow-hidden">
            <div class="brand-wordmark">{{ BRAND.company }}</div>
            <div class="text-caption text-medium-emphasis text-truncate">{{ storeLabel }}</div>
          </div>
        </div>

        <v-list-item
          v-for="item in visibleNav"
          :key="item.path"
          :to="item.path"
          :active="isActive(item.path)"
          class="admin-nav-item"
          :class="{ 'admin-nav-item--active': isActive(item.path) }"
        >
          <template #prepend>
            <v-icon :icon="item.icon" size="20"></v-icon>
          </template>
          <v-list-item-title>{{ item.title }}</v-list-item-title>
        </v-list-item>
      </v-list>

      <template #append>
        <div class="text-center text-caption text-medium-emphasis pb-1">
          {{ BRAND.productFull }} ·
          <a :href="BRAND.website" target="_blank" rel="noopener" class="brand-link">{{ BRAND.websiteLabel }}</a>
        </div>
        <v-divider class="mb-2"></v-divider>
        <v-list-item class="mb-2" :title="displayName" :subtitle="roleLabel">
          <template #prepend>
            <v-avatar size="32" color="white" class="admin-avatar">
              <span class="text-primary text-caption font-weight-bold">{{ initials }}</span>
            </v-avatar>
          </template>
          <template #append>
            <v-btn icon size="small" variant="text" color="white" aria-label="Sign out" @click="logout">
              <v-icon>mdi-logout</v-icon>
            </v-btn>
          </template>
        </v-list-item>
      </template>
    </v-navigation-drawer>

    <v-main>
      <v-app-bar class="admin-header px-6" height="64" elevation="0">
        <v-app-bar-nav-icon v-if="$vuetify.display.smAndDown" @click="drawer = !drawer"></v-app-bar-nav-icon>
        <v-spacer></v-spacer>

        <v-tooltip :text="notifications.isConnected ? 'Live updates connected' : 'Live updates offline'" location="bottom">
          <template #activator="{ props }">
            <v-icon v-bind="props" size="small" class="mr-3" :color="notifications.isConnected ? 'success' : 'grey'">
              mdi-access-point
            </v-icon>
          </template>
        </v-tooltip>

        <v-menu :close-on-content-click="false" max-width="380">
          <template #activator="{ props }">
            <v-btn icon class="mr-2" v-bind="props" aria-label="Notifications">
              <v-badge :content="notifications.unreadCount" :model-value="notifications.unreadCount > 0" color="error">
                <v-icon>mdi-bell</v-icon>
              </v-badge>
            </v-btn>
          </template>
          <v-card min-width="320">
            <v-card-title class="d-flex align-center">
              Notifications
              <v-spacer></v-spacer>
              <v-btn size="small" variant="text" :disabled="!notifications.notifications.length" @click="notifications.markAllAsRead()">
                Mark all read
              </v-btn>
            </v-card-title>
            <v-divider></v-divider>
            <v-list v-if="notifications.notifications.length" density="compact" max-height="360" class="overflow-y-auto">
              <v-list-item
                v-for="n in notifications.notifications"
                :key="n.id"
                :title="n.title"
                :subtitle="n.message"
                :class="{ 'font-weight-bold': !n.read }"
                @click="openNotification(n)"
              >
                <template #prepend>
                  <v-icon :color="n.type">{{ n.type === 'warning' ? 'mdi-alert' : 'mdi-information' }}</v-icon>
                </template>
              </v-list-item>
            </v-list>
            <v-card-text v-else class="text-medium-emphasis">No notifications yet.</v-card-text>
          </v-card>
        </v-menu>

        <v-menu>
          <template #activator="{ props }">
            <v-btn icon v-bind="props" aria-label="Account">
              <v-avatar size="32" color="primary">
                <span class="text-white text-caption font-weight-bold">{{ initials }}</span>
              </v-avatar>
            </v-btn>
          </template>
          <v-list>
            <v-list-item prepend-icon="mdi-account-key" title="Change password" to="/change-password"></v-list-item>
            <v-list-item v-if="authStore.isAdmin" prepend-icon="mdi-cog" title="Settings" to="/settings"></v-list-item>
            <v-list-item prepend-icon="mdi-logout" title="Sign out" @click="logout"></v-list-item>
          </v-list>
        </v-menu>
      </v-app-bar>

      <v-container fluid class="pa-6">
        <router-view />
      </v-container>
    </v-main>
  </v-app>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useBusinessStore } from '@/stores/business'
import { useNotificationStore, type Notification } from '@/stores/notifications'
import type { Role } from '@/api/types'
import { humanize } from '@/utils/format'
import { BRAND } from '@/brand'

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()
const business = useBusinessStore()
const notifications = useNotificationStore()

const drawer = ref(true)

/** Shows the store name configured in Settings when it differs from the product name. */
const storeLabel = computed(() => {
  const name = business.settings?.siteName
  return name && !name.toUpperCase().startsWith(BRAND.company) ? name : BRAND.product
})

const navItems: { path: string; title: string; icon: string; role: Role }[] = [
  { path: '/', title: 'Dashboard', icon: 'mdi-view-dashboard', role: 'manager' },
  { path: '/products', title: 'Products', icon: 'mdi-package-variant', role: 'manager' },
  { path: '/orders', title: 'Orders', icon: 'mdi-shopping', role: 'manager' },
  { path: '/customers', title: 'Customers', icon: 'mdi-account-group', role: 'manager' },
  { path: '/inventory', title: 'Inventory', icon: 'mdi-warehouse', role: 'manager' },
  { path: '/analytics', title: 'Analytics', icon: 'mdi-chart-line', role: 'manager' },
  { path: '/users', title: 'Users', icon: 'mdi-account-cog', role: 'admin' },
  { path: '/settings', title: 'Settings', icon: 'mdi-cog', role: 'admin' },
]

const visibleNav = computed(() => navItems.filter((i) => authStore.hasPermission(i.role)))
const isActive = (path: string) => (path === '/' ? route.path === '/' : route.path.startsWith(path))
const displayName = computed(() => [authStore.user?.firstName, authStore.user?.lastName].filter(Boolean).join(' ') || authStore.user?.email || '')
const initials = computed(() => (displayName.value.match(/\b\w/g) || ['?']).slice(0, 2).join('').toUpperCase())
const roleLabel = computed(() => humanize(authStore.user?.role ?? ''))

function openNotification(n: Notification) {
  notifications.markAsRead(n.id)
  if (n.link) router.push(n.link)
}

async function logout() {
  notifications.disconnect()
  await authStore.logout()
  router.push('/login')
}

onMounted(() => {
  business.load().catch(() => undefined)
  notifications.initialize()
})
onBeforeUnmount(() => notifications.disconnect())
</script>

<style scoped>
.admin-layout {
  background: linear-gradient(135deg, #1e293b 0%, #334155 25%, #475569 50%, #64748b 75%, #0f172a 100%);
  background-size: 400% 400%;
  animation: gradientShift 15s ease infinite;
  position: relative;
  overflow: hidden;
}

.admin-layout::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background:
    radial-gradient(circle at 20% 80%, rgba(0, 51, 111, 0.3) 0%, transparent 50%),
    radial-gradient(circle at 80% 20%, rgba(200, 16, 46, 0.08) 0%, transparent 50%),
    radial-gradient(circle at 40% 40%, rgba(80, 192, 240, 0.2) 0%, transparent 50%);
  animation: floatingShapes 20s ease-in-out infinite;
}

.admin-sidebar {
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.95) 0%, rgba(255, 255, 255, 0.9) 100%);
  backdrop-filter: blur(20px);
  border-right: 1px solid rgba(255, 255, 255, 0.3);
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);
  position: relative;
  z-index: 2;
}

.admin-sidebar::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background:
    url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><pattern id="grain" width="100" height="100" patternUnits="userSpaceOnUse"><circle cx="25" cy="25" r="1" fill="rgba(0,136,224,0.1)"/><circle cx="75" cy="75" r="1" fill="rgba(0,136,224,0.1)"/><circle cx="50" cy="10" r="0.5" fill="rgba(200,16,46,0.1)"/><circle cx="10" cy="50" r="0.5" fill="rgba(200,16,46,0.1)"/><circle cx="90" cy="30" r="0.8" fill="rgba(120,219,255,0.1)"/></pattern></defs><rect width="100" height="100" fill="url(%23grain)"/></svg>');
  opacity: 0.6;
  pointer-events: none;
}

.admin-header {
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.95) 0%, rgba(255, 255, 255, 0.9) 100%);
  backdrop-filter: blur(20px);
  border-bottom: 1px solid rgba(255, 255, 255, 0.3);
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
  position: relative;
  z-index: 2;
}

.admin-nav-item {
  transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1);
  border-radius: 12px;
  margin: 6px 12px;
  position: relative;
  overflow: hidden;
}

.admin-nav-item::before {
  content: '';
  position: absolute;
  top: 0;
  left: -100%;
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, transparent, rgba(0, 136, 224, 0.1), transparent);
  transition: left 0.5s ease;
}

.admin-nav-item:hover {
  background: linear-gradient(135deg, rgba(0, 136, 224, 0.15) 0%, rgba(0, 51, 111, 0.1) 100%);
  transform: translateX(8px) scale(1.02);
  box-shadow: 0 4px 15px rgba(0, 136, 224, 0.2);
}

.admin-nav-item:hover::before {
  left: 100%;
}

.admin-nav-item--active {
  background: linear-gradient(135deg, #00336F 0%, #0066B8 50%, #0088E0 100%);
  color: white;
  font-weight: 600;
  box-shadow: 0 6px 20px rgba(0, 136, 224, 0.4);
  transform: translateX(4px);
}

.admin-nav-item--active::after {
  content: '';
  position: absolute;
  right: -8px;
  top: 50%;
  transform: translateY(-50%);
  width: 4px;
  height: 60%;
  background: white;
  border-radius: 2px;
  box-shadow: 0 0 10px rgba(255, 255, 255, 0.5);
}

.admin-avatar {
  border: 3px solid linear-gradient(135deg, #00336F, #0088E0);
  box-shadow: 0 0 20px rgba(0, 136, 224, 0.3);
  position: relative;
  z-index: 1;
}

@keyframes gradientShift {
  0% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
}

@keyframes floatingShapes {
  0%, 100% {
    transform: translateY(0px) rotate(0deg) scale(1);
    opacity: 0.6;
  }
  33% {
    transform: translateY(-20px) rotate(120deg) scale(1.1);
    opacity: 0.8;
  }
  66% {
    transform: translateY(10px) rotate(240deg) scale(0.9);
    opacity: 0.4;
  }
}

/* Enhanced logo styling */
.admin-sidebar .v-list-item-avatar {
  box-shadow: 0 8px 25px rgba(0, 136, 224, 0.3);
  border-radius: 12px;
  overflow: hidden;
  position: relative;
}

.admin-sidebar .v-list-item-avatar::before {
  content: '';
  position: absolute;
  top: -2px;
  left: -2px;
  right: -2px;
  bottom: -2px;
  background: linear-gradient(135deg, #00336F, #0088E0, #C8102E);
  border-radius: 14px;
  z-index: -1;
  opacity: 0.8;
}

/* Notification bell enhancement */
.admin-header .v-btn {
  transition: all 0.3s ease;
  border-radius: 12px;
}

.admin-header .v-btn:hover {
  background: rgba(0, 136, 224, 0.1);
  transform: scale(1.05);
}

/* User menu enhancement */
.admin-header .v-menu .v-btn {
  box-shadow: 0 4px 15px rgba(0, 0, 0, 0.1);
  transition: all 0.3s ease;
}

.admin-header .v-menu .v-btn:hover {
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.15);
  transform: scale(1.05);
}
</style>

<style scoped>
.brand-wordmark {
  font-weight: 800;
  font-size: 1.05rem;
  letter-spacing: 0.06em;
  color: #00336f;
  text-shadow: 0 0 0.5px #c8102e;
  line-height: 1.2;
}
.brand-mark {
  background: #fff;
  box-shadow: 0 2px 8px rgba(0, 51, 111, 0.15);
}
.brand-link {
  color: #0088e0;
  text-decoration: none;
}
</style>
