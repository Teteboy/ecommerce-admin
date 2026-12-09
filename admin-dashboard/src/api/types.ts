/** Shapes returned by the backend. Money values arrive as decimal strings or numbers. */
export type Role = 'super_admin' | 'admin' | 'manager'
export type Money = string | number

export interface Pagination {
  page: number
  limit: number
  total: number
  pages: number
}

export interface User {
  id: string
  email: string
  firstName: string
  lastName: string
  role: Role
  mustChangePassword?: boolean
}

export interface AdminUser {
  id: string
  email: string
  first_name: string
  last_name: string
  role: Role
  is_active: boolean
  must_change_password: boolean
  last_login: string | null
  created_at: string
}

export interface Category {
  id: string
  name: string
  slug?: string
}

export interface Product {
  id: string
  name: string
  slug: string
  sku: string
  description: string | null
  short_description: string | null
  price: Money
  compare_price: Money | null
  cost_price: Money | null
  stock_quantity: number
  low_stock_threshold: number
  weight: Money | null
  is_active: boolean
  is_featured: boolean
  seo_title: string | null
  seo_description: string | null
  tags: string[] | null
  archived_at: string | null
  created_at: string
  updated_at: string
  image?: string | null
  images?: { id: string; url: string; isPrimary: boolean }[]
  categories: Category[]
}

export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'refunded'
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded' | 'partially_refunded'

export interface Address {
  firstName: string
  lastName: string
  company: string | null
  addressLine1: string
  addressLine2: string | null
  city: string
  state: string | null
  postalCode: string
  country: string
  phone?: string | null
}

export interface OrderSummary {
  id: string
  order_number: string
  status: OrderStatus
  payment_status: PaymentStatus
  subtotal: Money
  tax_amount: Money
  shipping_amount: Money
  discount_amount: Money
  total: Money
  currency: string
  created_at: string
  item_count: number
  customer: { id: string; email: string; firstName: string | null; lastName: string | null } | null
}

export interface OrderDetail extends Omit<OrderSummary, 'customer' | 'item_count'> {
  notes: string | null
  /** Tax rate applied when the order was created (percent); null for orders from before version 1.3. */
  tax_rate: Money | null
  /** true when the product prices already included the tax; null for older orders. */
  tax_inclusive: boolean | null
  customer: (OrderSummary['customer'] & { phone: string | null; company: string | null }) | null
  billing_address: Address | null
  shipping_address: Address | null
  items: { id: string; productId: string | null; productName: string; sku: string; quantity: number; price: Money; total: Money }[]
  status_history: { fromStatus: string | null; toStatus: string; toPaymentStatus: string | null; note: string | null; at: string }[]
}

export interface Customer {
  id: string
  email: string
  first_name: string | null
  last_name: string | null
  phone: string | null
  company: string | null
  accepts_marketing: boolean
  total_orders: number
  total_spent: Money
  last_order_date: string | null
  created_at: string
}

export interface InventoryItem {
  id: string
  name: string
  sku: string
  price: Money
  cost_price: Money | null
  stock_quantity: number
  low_stock_threshold: number
  is_active: boolean
  image: string | null
  stock_status: 'in_stock' | 'low_stock' | 'out_of_stock'
}

export type TaxMode = 'none' | 'exclusive' | 'inclusive'

export interface BusinessSettings {
  siteName: string
  currency: string
  /** Decimal places of the store currency: 0 for XAF, 2 for EUR. */
  currencyDecimals: number
  timezone: string
  language: 'en' | 'fr'
  country: string
  taxMode: TaxMode
  taxLabel: string
  /** Rate of the default tax, in percent; 0 when taxMode is "none". */
  defaultTaxRate: number
  defaultLowStockThreshold: number
}

export interface TaxRate {
  name: string
  rate: number
  isDefault: boolean
}

export interface StoreSettings {
  general: {
    siteName: string
    legalName: string
    siteUrl: string
    siteDescription: string
    contactEmail: string
    contactPhone: string
    address: { line1: string; line2: string; city: string; region: string; postalCode: string }
    country: string
    timezone: string
    language: 'en' | 'fr'
    currency: string
  }
  tax: { mode: TaxMode; label: string; rates: TaxRate[] }
  inventory: { defaultLowStockThreshold: number }
  notifications: { lowStockAlerts: boolean; orderNotifications: boolean }
}

export interface ProductCategory {
  id: string
  name: string
  slug: string
  description: string | null
  parentId: string | null
  isActive: boolean
  sortOrder: number
  productCount: number
  childCount: number
}

/** Allowed order status transitions — mirrors backend/src/services/orderService.ts. */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'processing', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: ['refunded'],
  cancelled: [],
  refunded: [],
}
