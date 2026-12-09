/** Real-time event names — must match backend/src/realtime.ts. */
export const EVENTS = {
  productCreated: 'product:created',
  productUpdated: 'product:updated',
  productDeleted: 'product:deleted',
  orderCreated: 'order:created',
  orderUpdated: 'order:updated',
  stockLow: 'inventory:low-stock',
} as const
