/**
 * Real-time notifications over an authenticated Socket.IO connection to the API origin.
 * Event names come from src/realtime/events.ts (mirrors the backend).
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { io, Socket } from 'socket.io-client'
import { TOKEN_KEY } from '@/api/client'
import { EVENTS } from '@/realtime/events'
import { i18n } from '@/i18n'
import { humanize } from '@/utils/format'

const t = i18n.global.t

export interface Notification {
  id: string
  type: 'info' | 'success' | 'warning' | 'error'
  title: string
  message: string
  timestamp: Date
  read: boolean
  link?: string
}

type Listener = (event: string, payload: Record<string, unknown>) => void

export const useNotificationStore = defineStore('notifications', () => {
  const notifications = ref<Notification[]>([])
  const socket = ref<Socket | null>(null)
  const isConnected = ref(false)
  const listeners = new Set<Listener>()

  const unreadCount = computed(() => notifications.value.filter((n) => !n.read).length)

  function add(n: Omit<Notification, 'id' | 'timestamp' | 'read'>) {
    notifications.value.unshift({ ...n, id: crypto.randomUUID(), timestamp: new Date(), read: false })
    if (notifications.value.length > 50) notifications.value.length = 50
  }

  function initialize() {
    const token = localStorage.getItem(TOKEN_KEY)
    if (!token || socket.value) return
    const url = import.meta.env.VITE_SOCKET_URL || undefined // same origin by default
    const s = io(url as string, { auth: { token }, transports: ['websocket', 'polling'] })
    socket.value = s
    s.on('connect', () => (isConnected.value = true))
    s.on('disconnect', () => (isConnected.value = false))
    s.on('connect_error', () => (isConnected.value = false))

    s.on(EVENTS.orderCreated, (p: { orderId: string; orderNumber: string }) => {
      add({ type: 'info', title: t('notifications.newOrder'), message: t('notifications.newOrderText', { number: p.orderNumber }), link: `/orders/${p.orderId}` })
      notify(EVENTS.orderCreated, p)
    })
    s.on(EVENTS.orderUpdated, (p: { orderId: string; orderNumber: string; status: string }) => {
      add({ type: 'success', title: t('notifications.orderUpdated'), message: t('notifications.orderUpdatedText', { number: p.orderNumber, status: humanize(String(p.status)) }), link: `/orders/${p.orderId}` })
      notify(EVENTS.orderUpdated, p)
    })
    s.on(EVENTS.stockLow, (p: { productId: string; stockQuantity: number }) => {
      add({ type: 'warning', title: t('notifications.lowStock'), message: t('notifications.lowStockText', { n: p.stockQuantity }), link: '/inventory' })
      notify(EVENTS.stockLow, p)
    })
    for (const ev of [EVENTS.productCreated, EVENTS.productUpdated, EVENTS.productDeleted]) {
      s.on(ev, (p: Record<string, unknown>) => notify(ev, p))
    }
  }

  function notify(event: string, payload: Record<string, unknown>) {
    listeners.forEach((l) => l(event, payload))
  }

  /** Lets a page refresh itself when relevant data changes. Returns an unsubscribe function. */
  function subscribe(listener: Listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  function disconnect() {
    socket.value?.disconnect()
    socket.value = null
    isConnected.value = false
  }

  const markAsRead = (id: string) => {
    const n = notifications.value.find((x) => x.id === id)
    if (n) n.read = true
  }
  const markAllAsRead = () => notifications.value.forEach((n) => (n.read = true))
  const removeNotification = (id: string) => (notifications.value = notifications.value.filter((n) => n.id !== id))
  const clearAll = () => (notifications.value = [])

  return { notifications, isConnected, unreadCount, initialize, disconnect, subscribe, add, markAsRead, markAllAsRead, removeNotification, clearAll }
})
