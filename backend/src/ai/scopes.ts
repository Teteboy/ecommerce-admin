/**
 * Permission scopes for AI integration API keys.
 * A key can only call operations whose scope it holds. Read scopes never allow writes.
 */
export const SCOPES = {
  'products:read': 'List and read products (without cost prices).',
  'products:read_cost': 'Also see cost prices and margins on products.',
  'products:create': 'Create products.',
  'products:update': 'Change product details (not stock).',
  'products:delete': 'Archive or delete products (confirmation required).',
  'orders:read': 'List and read orders. Phone numbers and addresses also need customers:read.',
  'orders:update': 'Change order status (not payment status).',
  'customers:read': 'Read customer records and purchase history.',
  'inventory:read': 'Read stock levels, low-stock lists and stock history.',
  'inventory:update': 'Adjust stock with a reason.',
  'analytics:read': 'Read sales, revenue, order and product analytics.',
  'reports:read': 'Generate sales, product, inventory and order-status reports.',
} as const;

export type Scope = keyof typeof SCOPES;
export const ALL_SCOPES = Object.keys(SCOPES) as Scope[];
export const READ_ONLY_SCOPES: Scope[] = ['products:read', 'orders:read', 'customers:read', 'inventory:read', 'analytics:read', 'reports:read'];
export const isScope = (s: unknown): s is Scope => typeof s === 'string' && s in SCOPES;
