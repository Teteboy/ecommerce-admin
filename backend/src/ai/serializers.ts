/**
 * Output shapes of the AI API: camelCase, explicit currency on every amount, no internal columns.
 * Personal data is only included where the key's scopes justify it (master prompt §8.2 rule 11).
 */
import { money } from '../lib/http';
import { TRANSITIONS, OrderStatus } from '../services/orderService';

const stockStatus = (qty: number, threshold: number) => (qty === 0 ? 'out_of_stock' : qty <= threshold ? 'low_stock' : 'in_stock');

export function product(r: any, o: { currency: string; includeCost: boolean }) {
  return {
    id: r.id,
    name: r.name,
    sku: r.sku,
    slug: r.slug,
    shortDescription: r.short_description,
    description: r.description,
    price: money(r.price),
    compareAtPrice: money(r.compare_price),
    ...(o.includeCost ? { costPrice: money(r.cost_price) } : {}),
    currency: o.currency,
    stockQuantity: r.stock_quantity,
    lowStockThreshold: r.low_stock_threshold,
    stockStatus: stockStatus(r.stock_quantity, r.low_stock_threshold),
    isActive: r.is_active,
    isFeatured: r.is_featured,
    archived: !!r.archived_at,
    tags: r.tags ?? [],
    categories: (r.categories ?? []).map((c: any) => ({ id: c.id, name: c.name })),
    ...(r.images ? { images: r.images.map((i: any) => ({ url: i.url, isPrimary: i.isPrimary })) } : r.image !== undefined ? { imageUrl: r.image } : {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const customerName = (c: any) => [c?.firstName, c?.lastName].filter(Boolean).join(' ') || null;

export function orderSummary(r: any) {
  return {
    id: r.id,
    orderNumber: r.order_number,
    status: r.status,
    paymentStatus: r.payment_status,
    currency: r.currency,
    subtotal: money(r.subtotal),
    tax: money(r.tax_amount),
    shipping: money(r.shipping_amount),
    discount: money(r.discount_amount),
    total: money(r.total),
    itemCount: r.item_count,
    customer: r.customer ? { id: r.customer.id, name: customerName(r.customer), email: r.customer.email } : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function orderDetail(r: any, o: { includeContact: boolean }) {
  return {
    ...orderSummary({ ...r, item_count: r.items?.length ?? 0 }),
    // Tax as applied when the order was created; null for orders created before version 1.3.
    taxRate: r.tax_rate === null || r.tax_rate === undefined ? null : Number(r.tax_rate),
    pricesIncludeTax: r.tax_inclusive ?? null,
    customer: r.customer
      ? {
          id: r.customer.id,
          name: customerName(r.customer),
          email: r.customer.email,
          ...(o.includeContact ? { phone: r.customer.phone, company: r.customer.company } : {}),
        }
      : null,
    ...(o.includeContact ? { shippingAddress: r.shipping_address, billingAddress: r.billing_address } : {}),
    notes: r.notes,
    items: (r.items ?? []).map((i: any) => ({
      productId: i.productId,
      name: i.productName,
      sku: i.sku,
      quantity: i.quantity,
      unitPrice: money(i.price),
      total: money(i.total),
    })),
    statusHistory: (r.status_history ?? []).map((h: any) => ({ from: h.fromStatus, to: h.toStatus, paymentStatus: h.toPaymentStatus, note: h.note, at: h.at })),
    allowedNextStatuses: TRANSITIONS[r.status as OrderStatus] ?? [],
  };
}

export function customer(r: any) {
  return {
    id: r.id,
    email: r.email,
    firstName: r.first_name,
    lastName: r.last_name,
    phone: r.phone,
    company: r.company,
    acceptsMarketing: r.accepts_marketing,
    orderCount: r.total_orders,
    totalSpent: money(r.total_spent),
    currency: r.currency,
    lastOrderAt: r.last_order_date,
    createdAt: r.created_at,
    ...(r.addresses ? { addresses: r.addresses } : {}),
  };
}

export function inventoryItem(r: any) {
  return {
    productId: r.id,
    name: r.name,
    sku: r.sku,
    stockQuantity: r.stock_quantity,
    lowStockThreshold: r.low_stock_threshold,
    stockStatus: r.stock_status ?? stockStatus(r.stock_quantity, r.low_stock_threshold),
    isActive: r.is_active,
    ...(r.archived_at !== undefined ? { archived: !!r.archived_at } : {}),
    updatedAt: r.updated_at,
  };
}

export function ledgerEntry(r: any) {
  return {
    id: r.id,
    type: r.transaction_type,
    change: r.ledger_version === 1 && r.transaction_type === 'adjustment' ? null : r.quantity,
    balanceAfter: r.balance_after,
    reason: r.reason,
    reference: r.reference_type ? { type: r.reference_type, id: r.reference_id } : null,
    at: r.created_at,
    ...(r.ledger_version === 1 ? { note: 'Recorded before the stock ledger existed; the change may be an absolute value.' } : {}),
  };
}
