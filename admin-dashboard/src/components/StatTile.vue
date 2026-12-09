<template>
  <component
    :is="to ? 'router-link' : 'div'"
    :to="to"
    class="skz-tile"
    :class="{ 'skz-tile--link': !!to || clickable }"
    :role="clickable && !to ? 'button' : undefined"
    :tabindex="clickable && !to ? 0 : undefined"
    @click="clickable ? $emit('select') : undefined"
    @keydown.enter="clickable ? $emit('select') : undefined"
  >
    <div class="skz-tile__label">
      <span class="skz-tile__node" :class="`skz-tile__node--${tone}`" aria-hidden="true"></span>
      {{ label }}
    </div>
    <div class="skz-tile__value">{{ value }}</div>
    <div v-if="$slots.default || caption" class="skz-tile__caption">
      <slot>{{ caption }}</slot>
    </div>
  </component>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    label: string
    value: string | number
    caption?: string
    /** Meaning of the figure; shown as the node colour, never as a full-colour background. */
    tone?: 'neutral' | 'live' | 'ok' | 'warn' | 'danger'
    to?: string
    clickable?: boolean
  }>(),
  { tone: 'neutral', caption: undefined, to: undefined },
)
defineEmits<{ select: [] }>()
</script>

<style scoped>
.skz-tile {
  display: block;
  height: 100%;
  padding: 18px 20px;
  background: var(--skz-surface);
  border: 1px solid var(--skz-hairline);
  border-radius: var(--skz-radius);
  color: inherit;
  text-decoration: none;
}
.skz-tile--link {
  cursor: pointer;
}
.skz-tile--link:hover {
  border-color: var(--skz-hairline-strong);
}
.skz-tile__label {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--skz-ink-2);
  font-size: 0.875rem;
  font-weight: 500;
}
.skz-tile__node {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  box-shadow: 0 0 0 3px rgba(0, 0, 0, 0.04);
  flex: none;
}
.skz-tile__node--neutral { background: var(--skz-ink-3); }
.skz-tile__node--live { background: var(--skz-electric); box-shadow: 0 0 0 3px rgba(0, 136, 224, 0.18); }
.skz-tile__node--ok { background: var(--skz-ok); box-shadow: 0 0 0 3px rgba(28, 138, 90, 0.15); }
.skz-tile__node--warn { background: var(--skz-warn); box-shadow: 0 0 0 3px rgba(178, 106, 0, 0.15); }
.skz-tile__node--danger { background: var(--skz-danger); box-shadow: 0 0 0 3px rgba(200, 16, 46, 0.15); }
.skz-tile__value {
  margin-top: 10px;
  font-size: 1.75rem;
  line-height: 1.15;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--skz-ink);
  overflow-wrap: anywhere;
}
.skz-tile__caption {
  margin-top: 6px;
  color: var(--skz-ink-3);
  font-size: 0.8125rem;
}
</style>
