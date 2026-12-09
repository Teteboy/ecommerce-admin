/// <reference types="vitest" />
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// The dev server proxies the API and Socket.IO to the backend so the browser talks to one origin,
// exactly like production behind the reverse proxy. Nothing is logged here (SEC-09).
const API_TARGET = process.env.VITE_DEV_API_TARGET || 'http://localhost:5000'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 3002,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
      '/uploads': { target: API_TARGET, changeOrigin: true },
      '/socket.io': { target: API_TARGET, changeOrigin: true, ws: true },
    },
  },
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vuetify: ['vuetify', 'vuetify/components', 'vuetify/directives', 'vuetify/locale'],
          charts: ['chart.js', 'vue-chartjs'],
          vendor: ['vue', 'vue-router', 'pinia', 'vue-i18n', 'axios', 'socket.io-client'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
    // Vuetify ships CSS imports inside its components; inlining lets Vite handle them in tests.
    server: { deps: { inline: ['vuetify'] } },
  },
})
