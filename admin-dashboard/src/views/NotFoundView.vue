<template>
  <div class="skz-404">
    <div class="skz-404__inner">
      <img :src="BRAND.logoSmall" alt="" width="64" height="64" class="skz-404__logo" />
      <p class="skz-404__code">Error 404</p>
      <h1 class="skz-404__title">This page does not exist</h1>
      <p class="skz-404__text">The address may be mistyped, or the page was moved. Check the link or go back to the dashboard.</p>
      <div class="d-flex flex-wrap ga-2 justify-center">
        <v-btn color="primary" to="/">Go to the dashboard</v-btn>
        <v-btn variant="outlined" @click="$router.back()">Go back</v-btn>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { BRAND } from '@/brand'
</script>

<style scoped>
.skz-404 {
  display: grid;
  place-items: center;
  min-height: 100vh;
  padding: 24px;
  background: var(--skz-canvas);
}
.skz-404__inner {
  max-width: 440px;
  text-align: center;
}
.skz-404__logo {
  border-radius: 12px;
  margin-bottom: 24px;
}
.skz-404__code {
  margin: 0 0 8px;
  font-weight: 600;
  color: var(--skz-action);
}
.skz-404__title {
  margin: 0 0 12px;
  font-size: 1.75rem;
  font-weight: 600;
  color: var(--skz-ink);
}
.skz-404__text {
  margin: 0 0 28px;
  color: var(--skz-ink-2);
}
</style>
