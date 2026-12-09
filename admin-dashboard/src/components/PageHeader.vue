<template>
  <header class="skz-page-header">
    <div class="skz-page-header__text">
      <router-link v-if="back" :to="back.to" class="skz-page-header__back">
        <v-icon size="16" icon="mdi-arrow-left" />
        <span>{{ back.label }}</span>
      </router-link>
      <h1 class="skz-page-header__title">{{ title }}</h1>
      <p v-if="$slots.subtitle || subtitle" class="skz-page-header__subtitle">
        <slot name="subtitle">{{ subtitle }}</slot>
      </p>
    </div>
    <div v-if="$slots.default" class="skz-page-header__actions">
      <slot />
    </div>
  </header>
</template>

<script setup lang="ts">
defineProps<{ title: string; subtitle?: string; back?: { to: string; label: string } }>()
</script>

<style scoped>
.skz-page-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 24px;
}
.skz-page-header__title {
  font-size: 1.75rem;
  line-height: 1.2;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--skz-ink);
  margin: 0;
}
.skz-page-header__back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 8px;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--skz-action);
  text-decoration: none;
}
.skz-page-header__back:hover {
  text-decoration: underline;
}
.skz-page-header__subtitle {
  margin: 6px 0 0;
  color: var(--skz-ink-2);
  font-size: 0.9375rem;
  max-width: 70ch;
}
.skz-page-header__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
