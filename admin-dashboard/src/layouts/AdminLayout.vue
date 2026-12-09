<template>
  <v-app class="skz-app">
    <v-navigation-drawer
      v-model="drawer"
      :permanent="$vuetify.display.mdAndUp"
      :temporary="$vuetify.display.smAndDown"
      width="264"
      class="skz-sidebar"
      color="secondary"
    >
      <NetworkPattern />

      <div class="skz-sidebar__inner">
        <router-link to="/" class="skz-brand" :aria-label="t('layout.homeLabel')">
          <span class="skz-brand__tile">
            <img :src="BRAND.logoSmall" alt="" width="44" height="44" />
          </span>
          <span class="skz-brand__text">
            <span class="skz-brand__name">{{ BRAND.company }}</span>
            <span class="skz-brand__product">{{ BRAND.product }}</span>
          </span>
        </router-link>

        <nav class="skz-nav" :aria-label="t('layout.mainNav')">
          <router-link
            v-for="item in visibleNav"
            :key="item.path"
            :to="item.path"
            class="skz-nav__item"
            :class="{ 'skz-nav__item--active': isActive(item.path) }"
            :aria-current="isActive(item.path) ? 'page' : undefined"
            @click="closeOnMobile"
          >
            <span class="skz-nav__node" aria-hidden="true"></span>
            <v-icon :icon="item.icon" size="18" class="skz-nav__icon" />
            <span>{{ t(item.titleKey) }}</span>
          </router-link>
        </nav>

        <div class="skz-sidebar__footer">
          <div class="skz-user">
            <span class="skz-user__avatar" aria-hidden="true">{{ initials }}</span>
            <span class="skz-user__text">
              <span class="skz-user__name">{{ displayName }}</span>
              <span class="skz-user__role">{{ roleLabel }}</span>
            </span>
            <v-btn icon variant="text" size="small" class="skz-user__out" :aria-label="t('layout.signOut')" @click="logout">
              <v-icon size="18">mdi-logout</v-icon>
            </v-btn>
          </div>
          <a :href="BRAND.website" target="_blank" rel="noopener" class="skz-sidebar__site">{{ BRAND.websiteLabel }}</a>
        </div>
      </div>
    </v-navigation-drawer>

    <v-app-bar flat height="60" class="skz-topbar">
      <v-app-bar-nav-icon v-if="$vuetify.display.smAndDown" :aria-label="t('layout.openNav')" @click="drawer = !drawer" />
      <div class="skz-topbar__store">{{ storeLabel }}</div>
      <v-spacer />

      <span
        class="skz-live"
        :class="{ 'skz-live--on': notifications.isConnected }"
        :title="notifications.isConnected ? t('layout.liveOn') : t('layout.liveOff')"
      >
        <span class="skz-live__dot" aria-hidden="true"></span>
        <span class="d-none d-sm-inline">{{ notifications.isConnected ? t('layout.live') : t('layout.offline') }}</span>
      </span>

      <v-menu :close-on-content-click="false" max-width="380">
        <template #activator="{ props }">
          <v-btn icon variant="text" v-bind="props" :aria-label="t('layout.notifications')">
            <v-badge :content="notifications.unreadCount" :model-value="notifications.unreadCount > 0" color="brand-red">
              <v-icon>mdi-bell-outline</v-icon>
            </v-badge>
          </v-btn>
        </template>
        <v-card min-width="320">
          <v-card-title class="d-flex align-center text-subtitle-1 font-weight-bold">
            {{ t('layout.notifications') }}
            <v-spacer />
            <v-btn size="small" variant="text" :disabled="!notifications.notifications.length" @click="notifications.markAllAsRead()">
              {{ t('layout.markAllRead') }}
            </v-btn>
          </v-card-title>
          <v-divider />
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
                <v-icon :color="n.type === 'warning' ? 'warning' : 'accent'" size="20">
                  {{ n.type === 'warning' ? 'mdi-alert-outline' : 'mdi-information-outline' }}
                </v-icon>
              </template>
            </v-list-item>
          </v-list>
          <v-card-text v-else class="text-medium-emphasis">{{ t('layout.notificationsEmpty') }}</v-card-text>
        </v-card>
      </v-menu>

      <v-menu>
        <template #activator="{ props }">
          <v-btn icon variant="text" v-bind="props" :aria-label="t('layout.account')">
            <span class="skz-user__avatar skz-user__avatar--light" aria-hidden="true">{{ initials }}</span>
          </v-btn>
        </template>
        <v-list density="compact" min-width="220">
          <v-list-item :title="displayName" :subtitle="authStore.user?.email" />
          <v-divider />
          <v-list-item prepend-icon="mdi-key-outline" :title="t('layout.changePassword')" to="/change-password" />
          <v-list-item v-if="authStore.isAdmin" prepend-icon="mdi-cog-outline" :title="t('layout.settings')" to="/settings" />
          <v-divider />
          <v-list-subheader>{{ t('layout.language') }}</v-list-subheader>
          <v-list-item
            v-for="l in LANGUAGES"
            :key="l.code"
            :title="l.label"
            :lang="l.code"
            :active="locale === l.code"
            color="primary"
            :append-icon="locale === l.code ? 'mdi-check' : undefined"
            @click="chooseLocale(l.code)"
          />
          <v-divider />
          <v-list-item prepend-icon="mdi-logout" :title="t('layout.signOut')" @click="logout" />
        </v-list>
      </v-menu>
    </v-app-bar>

    <v-main class="skz-main">
      <div class="skz-content">
        <router-view />
      </div>
    </v-main>
  </v-app>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDisplay } from 'vuetify'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useBusinessStore } from '@/stores/business'
import { useNotificationStore, type Notification } from '@/stores/notifications'
import type { Role } from '@/api/types'
import { humanize } from '@/utils/format'
import { BRAND } from '@/brand'
import NetworkPattern from '@/components/NetworkPattern.vue'
import { useI18n } from 'vue-i18n'
import { LANGUAGES, chooseLocale } from '@/i18n'

const { t, locale } = useI18n()

const router = useRouter()
const route = useRoute()
const display = useDisplay()
const authStore = useAuthStore()
const business = useBusinessStore()
const notifications = useNotificationStore()

const drawer = ref(true)

const navItems: { path: string; titleKey: string; icon: string; role: Role }[] = [
  { path: '/', titleKey: 'nav.dashboard', icon: 'mdi-view-grid-outline', role: 'manager' },
  { path: '/orders', titleKey: 'nav.orders', icon: 'mdi-receipt-text-outline', role: 'manager' },
  { path: '/products', titleKey: 'nav.products', icon: 'mdi-package-variant-closed', role: 'manager' },
  { path: '/categories', titleKey: 'nav.categories', icon: 'mdi-shape-outline', role: 'manager' },
  { path: '/inventory', titleKey: 'nav.inventory', icon: 'mdi-warehouse', role: 'manager' },
  { path: '/customers', titleKey: 'nav.customers', icon: 'mdi-account-group-outline', role: 'manager' },
  { path: '/analytics', titleKey: 'nav.analytics', icon: 'mdi-chart-timeline-variant', role: 'manager' },
  { path: '/ai-integration', titleKey: 'nav.aiIntegration', icon: 'mdi-robot-outline', role: 'admin' },
  { path: '/users', titleKey: 'nav.users', icon: 'mdi-account-key-outline', role: 'admin' },
  { path: '/settings', titleKey: 'nav.settings', icon: 'mdi-cog-outline', role: 'admin' },
]

const visibleNav = computed(() => navItems.filter((i) => authStore.hasPermission(i.role)))
const isActive = (path: string) => (path === '/' ? route.path === '/' : route.path.startsWith(path))
const displayName = computed(() => [authStore.user?.firstName, authStore.user?.lastName].filter(Boolean).join(' ') || authStore.user?.email || '')
const initials = computed(() => (displayName.value.match(/\b\w/g) || ['?']).slice(0, 2).join('').toUpperCase())
const roleLabel = computed(() => humanize(authStore.user?.role ?? ''))
const storeLabel = computed(() => business.settings?.siteName || `${BRAND.company} ${BRAND.product}`)

function closeOnMobile() {
  if (display.smAndDown.value) drawer.value = false
}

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
/* Sidebar: the one bold surface — deep brand blue with the node network. */
.skz-sidebar {
  background: linear-gradient(180deg, var(--skz-deep) 0%, var(--skz-deep-2) 100%) !important;
  border-right: none !important;
  color: #fff;
  overflow: hidden;
}
.skz-sidebar__inner {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 100%;
  padding: 18px 14px 14px;
}

.skz-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 6px 22px;
  color: #fff;
  text-decoration: none;
}
.skz-brand__tile {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  flex: none;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.25), 0 6px 18px rgba(0, 0, 0, 0.25);
}
.skz-brand__tile img {
  border-radius: 8px;
}
.skz-brand__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.skz-brand__name {
  font-weight: 700;
  font-size: 1.05rem;
  letter-spacing: 0.04em;
}
.skz-brand__product {
  font-size: 0.8125rem;
  color: rgba(255, 255, 255, 0.7);
}

/* Navigation drawn as a schematic trace: a line with a node per destination. */
.skz-nav {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-left: 14px;
}
.skz-nav::before {
  content: '';
  position: absolute;
  left: 18px;
  top: 14px;
  bottom: 14px;
  width: 1px;
  background: rgba(255, 255, 255, 0.18);
}
.skz-nav__item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 42px;
  padding: 0 12px 0 22px;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.74);
  text-decoration: none;
  font-size: 0.9375rem;
  font-weight: 500;
}
.skz-nav__item:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.06);
}
.skz-nav__node {
  position: absolute;
  left: 1px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--skz-deep);
  border: 1.5px solid rgba(255, 255, 255, 0.45);
}
.skz-nav__item--active {
  color: #fff;
  background: rgba(80, 192, 240, 0.12);
  font-weight: 600;
}
.skz-nav__item--active .skz-nav__node {
  left: 0;
  width: 9px;
  height: 9px;
  background: var(--skz-sky);
  border-color: var(--skz-sky);
  box-shadow: 0 0 0 4px rgba(80, 192, 240, 0.22), 0 0 12px rgba(80, 192, 240, 0.7);
}
.skz-nav__icon {
  opacity: 0.9;
}

.skz-sidebar__footer {
  margin-top: auto;
  padding-top: 18px;
}
.skz-user {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.07);
}
.skz-user__avatar {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 50%;
  background: var(--skz-sky);
  color: var(--skz-deep-2);
  font-weight: 700;
  font-size: 0.8125rem;
}
.skz-user__avatar--light {
  background: var(--skz-deep);
  color: #fff;
}
.skz-user__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}
.skz-user__name {
  font-size: 0.875rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.skz-user__role {
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.65);
}
.skz-user__out {
  color: rgba(255, 255, 255, 0.8) !important;
}
.skz-sidebar__site {
  display: block;
  margin-top: 10px;
  text-align: center;
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.55);
  text-decoration: none;
}
.skz-sidebar__site:hover {
  color: #fff;
}

/* Top bar: quiet, white, hairline. */
.skz-topbar {
  background: var(--skz-surface) !important;
  border-bottom: 1px solid var(--skz-hairline) !important;
  padding: 0 12px 0 20px;
}
.skz-topbar__store {
  font-weight: 600;
  color: var(--skz-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.skz-live {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: 8px;
  font-size: 0.8125rem;
  color: var(--skz-ink-3);
}
.skz-live__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--skz-ink-3);
}
.skz-live--on {
  color: var(--skz-ok);
}
.skz-live--on .skz-live__dot {
  background: var(--skz-ok);
  box-shadow: 0 0 0 3px rgba(28, 138, 90, 0.18);
}

.skz-main {
  background: var(--skz-canvas);
}
.skz-content {
  max-width: 1440px;
  margin: 0 auto;
  padding: 28px 28px 48px;
}
@media (max-width: 600px) {
  .skz-content {
    padding: 20px 16px 40px;
  }
}
</style>
