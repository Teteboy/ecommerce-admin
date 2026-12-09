<template>
  <!-- Decorative node network echoing the sphere in the SCHEMACKOZO logo. Hidden from assistive tech. -->
  <svg class="skz-network" :viewBox="`0 0 ${width} ${height}`" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <g :stroke="lineColor" stroke-width="0.8" fill="none">
      <line v-for="(e, i) in edges" :key="`e${i}`" :x1="e[0].x" :y1="e[0].y" :x2="e[1].x" :y2="e[1].y" />
    </g>
    <g>
      <circle v-for="(n, i) in nodes" :key="`n${i}`" :cx="n.x" :cy="n.y" :r="n.r" :fill="n.lit ? litColor : nodeColor" />
    </g>
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    width?: number
    height?: number
    count?: number
    seed?: number
    lineColor?: string
    nodeColor?: string
    litColor?: string
  }>(),
  {
    width: 280,
    height: 900,
    count: 46,
    seed: 7,
    lineColor: 'rgba(255,255,255,0.10)',
    nodeColor: 'rgba(255,255,255,0.22)',
    litColor: '#50C0F0',
  },
)

/** Small deterministic PRNG so the pattern is identical on every render. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

const nodes = computed(() => {
  const r = rng(props.seed)
  return Array.from({ length: props.count }, (_, i) => ({
    x: Math.round(r() * props.width),
    y: Math.round(r() * props.height),
    r: r() > 0.85 ? 2.6 : 1.6,
    lit: i % 11 === 3,
  }))
})

/** Connects each node to its two nearest neighbours, like a triangulated sphere. */
const edges = computed(() => {
  const out: [{ x: number; y: number }, { x: number; y: number }][] = []
  const seen = new Set<string>()
  nodes.value.forEach((a, i) => {
    nodes.value
      .map((b, j) => ({ j, d: (a.x - b.x) ** 2 + (a.y - b.y) ** 2 }))
      .filter((x) => x.j !== i)
      .sort((p, q) => p.d - q.d)
      .slice(0, 2)
      .forEach(({ j }) => {
        const key = i < j ? `${i}-${j}` : `${j}-${i}`
        if (!seen.has(key)) {
          seen.add(key)
          out.push([a, nodes.value[j]])
        }
      })
  })
  return out
})
</script>

<style scoped>
.skz-network {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
