/**
 * The AI integration API, defined once.
 *
 * Each operation declares its method, path, required scope, idempotency rule, validation and
 * handler. The same list builds the Express router, the /capabilities answer and the OpenAPI
 * document, so documentation cannot drift from what is implemented.
 *
 * Every handler calls the shared services in ../services — the AI API has no business rules of
 * its own (master prompt §6: "reuse existing business logic").
 */
import { Response } from 'express';
import { body, param, query as q, ValidationChain } from 'express-validator';
import { AppError } from '../lib/http';
import { writeAudit, AuditActor } from '../lib/audit';
import { withTransaction } from '../config/database';
import { AiRequest } from '../middleware/apiKeyAuth';
import { Scope } from './scopes';
import * as S from './serializers';
import * as analytics from '../services/analyticsService';
import { createProduct, deleteProduct, getProduct, listProducts, SORTABLE, updateProduct } from '../services/productService';
import { changeOrderStatus, getOrder, listOrders, ORDER_SORTABLE, ORDER_STATUSES, PAYMENT_STATUSES } from '../services/orderService';
import { assertCustomerExists, getCustomer, listCustomers } from '../services/customerService';
import { applyStockChange, getInventoryItem, listInventory, stockHistory } from '../services/inventoryService';
import { buildReport, defaultReportPeriod, PERIODS, REPORT_TYPES, ReportPeriod, ReportType, toCsv } from '../services/reportService';
import { listCategories } from '../services/categoryService';
import { currencyDecimals } from '../lib/currency';
import { getBusinessSettings } from '../services/settingsService';
import { emitToStaff, EVENTS } from '../realtime';
import { APP_VERSION } from '../lib/version';
import { ALL_SCOPES, SCOPES } from './scopes';

export const API_VERSION = 'v1';

export interface FieldDoc {
  name: string;
  in: 'path' | 'query' | 'body';
  type: 'string' | 'integer' | 'number' | 'boolean' | 'array' | 'object';
  required?: boolean;
  description: string;
  enum?: readonly string[];
  items?: 'string' | 'object';
}

export interface Operation {
  id: string;
  method: 'get' | 'post' | 'patch' | 'delete';
  path: string; // Express path relative to /api/v1/ai
  scope: Scope | null; // null = any valid key
  summary: string;
  description: string;
  idempotency: 'required' | 'optional' | 'none';
  confirmation?: string; // what the agent must confirm with the user before calling
  fields: FieldDoc[];
  validators: ValidationChain[];
  handler: (req: AiRequest, res: Response) => Promise<unknown>;
}

// ---------------------------------------------------------------- helpers

const actor = (req: AiRequest): AuditActor => ({ type: 'api_key', id: req.apiKey!.id, label: req.apiKey!.name });
const has = (req: AiRequest, s: Scope) => req.apiKey!.scopes.includes(s);

export function ok(res: Response, data: unknown, meta: Record<string, unknown> = {}, status = 200) {
  return res.status(status).json({ success: true, data, meta: { requestId: res.locals.requestId, ...meta } });
}

const pageFields: FieldDoc[] = [
  { name: 'page', in: 'query', type: 'integer', description: 'Page number, from 1.' },
  { name: 'limit', in: 'query', type: 'integer', description: 'Items per page, 1–100 (default 20).' },
];
const pageValidators = [q('page').optional().isInt({ min: 1, max: 100000 }).toInt(), q('limit').optional().isInt({ min: 1, max: 100 }).toInt()];
const paging = (req: AiRequest) => ({ page: (req.query.page as unknown as number) || 1, limit: (req.query.limit as unknown as number) || 20 });

const periodFields: FieldDoc[] = [
  { name: 'startDate', in: 'query', type: 'string', description: 'First day, YYYY-MM-DD (store time zone). Default: 29 days before endDate.' },
  { name: 'endDate', in: 'query', type: 'string', description: 'Last day, YYYY-MM-DD, inclusive. Default: today.' },
];
const dateV = (n: string) => q(n).optional().isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage(`${n} must be YYYY-MM-DD`);
const periodValidators = [dateV('startDate'), dateV('endDate')];

function periodOf(req: AiRequest, defaultDays = 30): analytics.Period {
  const def = analytics.defaultPeriod(defaultDays);
  const end = (req.query.endDate as string) || def.end;
  const start = (req.query.startDate as string) || (req.query.endDate ? analytics.defaultPeriod(defaultDays, new Date(`${end}T12:00:00Z`)).start : def.start);
  if (Date.parse(end) < Date.parse(start)) throw new AppError('VALIDATION_FAILED', 'endDate must be on or after startDate.');
  if ((Date.parse(end) - Date.parse(start)) / 86_400_000 > 3660) throw new AppError('VALIDATION_FAILED', 'The range may cover at most 10 years.');
  return { start, end };
}

const UUID_FIELD = (name: string, what: string): FieldDoc => ({ name, in: 'path', type: 'string', required: true, description: `${what} ID (UUID).` });

/** Input accepted for product writes (AI API names → service names). */
const PRODUCT_BODY: FieldDoc[] = [
  { name: 'name', in: 'body', type: 'string', description: 'Product name (1–255 characters).' },
  { name: 'sku', in: 'body', type: 'string', description: 'Unique stock-keeping unit (1–100 characters).' },
  { name: 'price', in: 'body', type: 'number', description: 'Selling price in the store currency, ≥ 0.' },
  { name: 'compareAtPrice', in: 'body', type: 'number', description: 'Optional reference ("was") price.' },
  { name: 'costPrice', in: 'body', type: 'number', description: 'Optional purchase cost (needs products:read_cost to read back).' },
  { name: 'shortDescription', in: 'body', type: 'string', description: 'Up to 500 characters.' },
  { name: 'description', in: 'body', type: 'string', description: 'Up to 20 000 characters.' },
  { name: 'categoryIds', in: 'body', type: 'array', items: 'string', description: 'Existing category IDs.' },
  { name: 'lowStockThreshold', in: 'body', type: 'integer', description: 'Alert when stock is at or below this number.' },
  { name: 'isActive', in: 'body', type: 'boolean', description: 'Available for orders. Default true.' },
  { name: 'isFeatured', in: 'body', type: 'boolean', description: 'Featured flag.' },
  { name: 'tags', in: 'body', type: 'array', items: 'string', description: 'Up to 50 tags.' },
];

function productValidators(required: boolean): ValidationChain[] {
  const f = (n: string) => (required ? body(n).exists({ values: 'falsy' }).withMessage(`${n} is required`) : body(n).optional());
  return [
    f('name').isString().trim().isLength({ min: 1, max: 255 }),
    f('sku').isString().trim().isLength({ min: 1, max: 100 }),
    (required ? body('price').exists().withMessage('price is required') : body('price').optional()).isFloat({ min: 0, max: 99_999_999 }).toFloat(),
    body('compareAtPrice').optional({ values: 'null' }).isFloat({ min: 0, max: 99_999_999 }).toFloat(),
    body('costPrice').optional({ values: 'null' }).isFloat({ min: 0, max: 99_999_999 }).toFloat(),
    body('shortDescription').optional({ values: 'null' }).isString().isLength({ max: 500 }),
    body('description').optional({ values: 'null' }).isString().isLength({ max: 20000 }),
    body('categoryIds').optional().isArray({ max: 50 }),
    body('categoryIds.*').isUUID(),
    body('lowStockThreshold').optional().isInt({ min: 0, max: 1_000_000_000 }).toInt(),
    body('isActive').optional().isBoolean({ strict: true }),
    body('isFeatured').optional().isBoolean({ strict: true }),
    body('tags').optional().isArray({ max: 50 }),
    body('tags.*').isString().trim().isLength({ min: 1, max: 50 }),
    body('stockQuantity')
      .not()
      .exists()
      .withMessage('Stock cannot be set here. Use PATCH /inventory/{productId} (initialStock is accepted when creating).'),
  ];
}

function productInput(b: any) {
  return {
    name: b.name,
    sku: b.sku,
    price: b.price,
    comparePrice: b.compareAtPrice,
    costPrice: b.costPrice,
    shortDescription: b.shortDescription,
    description: b.description,
    categoryIds: b.categoryIds,
    lowStockThreshold: b.lowStockThreshold,
    isActive: b.isActive,
    isFeatured: b.isFeatured,
    tags: b.tags,
  };
}

const KNOWN_PRODUCT_KEYS = new Set([...PRODUCT_BODY.map((f) => f.name), 'initialStock', 'stockQuantity']);
function rejectUnknownKeys(b: unknown, known: Set<string>) {
  const extra = Object.keys((b as object) ?? {}).filter((k) => !known.has(k));
  if (extra.length) throw new AppError('VALIDATION_FAILED', `Unknown fields: ${extra.join(', ')}`, { unknownFields: extra });
}

async function productOut(req: AiRequest, row: any) {
  const { currency } = await getBusinessSettings();
  return S.product(row, { currency, includeCost: has(req, 'products:read_cost') });
}

// ---------------------------------------------------------------- operations

export const OPERATIONS: Operation[] = [
  {
    id: 'getStatus',
    method: 'get',
    path: '/status',
    scope: null,
    summary: 'Check the connection and the API key',
    description:
      'Returns the API and application versions, the store settings an agent needs (currency and its decimal places, time zone, country, language, tax mode and default rate) and the key name, scopes and expiry. Call this first.',
    idempotency: 'none',
    fields: [],
    validators: [],
    handler: async (req, res) => {
      const s = await getBusinessSettings();
      ok(res, {
        connected: true,
        apiVersion: API_VERSION,
        applicationVersion: APP_VERSION,
        serverTime: new Date().toISOString(),
        store: {
          currency: s.currency,
          currencyDecimals: currencyDecimals(s.currency),
          timezone: s.timezone,
          country: s.country || null,
          language: s.language,
          tax: { mode: s.taxMode, label: s.taxLabel, defaultRatePercent: s.taxRatePercent },
        },
        apiKey: { name: req.apiKey!.name, prefix: req.apiKey!.prefix, scopes: req.apiKey!.scopes, expiresAt: req.apiKey!.expiresAt },
      });
    },
  },
  {
    id: 'getCapabilities',
    method: 'get',
    path: '/capabilities',
    scope: null,
    summary: 'List the operations this key may call',
    description: 'Every operation with its method, path, required scope, idempotency rule, confirmation advice and whether this key is allowed to call it.',
    idempotency: 'none',
    fields: [],
    validators: [],
    handler: async (req, res) => {
      ok(res, {
        apiVersion: API_VERSION,
        authorizedScopes: req.apiKey!.scopes,
        scopes: ALL_SCOPES.map((s) => ({ scope: s, description: SCOPES[s], granted: req.apiKey!.scopes.includes(s) })),
        operations: OPERATIONS.map((o) => ({
          id: o.id,
          method: o.method.toUpperCase(),
          path: `/api/v1/ai${o.path.replace(/:(\w+)/g, '{$1}')}`,
          summary: o.summary,
          requiredScope: o.scope,
          allowed: o.scope === null || req.apiKey!.scopes.includes(o.scope),
          idempotencyKey: o.idempotency,
          ...(o.confirmation ? { confirmBeforeCalling: o.confirmation } : {}),
        })),
      });
    },
  },

  // ------------------------------------------------------------ products
  {
    id: 'listProducts',
    method: 'get',
    path: '/products',
    scope: 'products:read',
    summary: 'List or search products',
    description: 'Paginated. Archived products are excluded unless includeArchived=true.',
    idempotency: 'none',
    fields: [
      ...pageFields,
      { name: 'search', in: 'query', type: 'string', description: 'Matches name, description or SKU (case-insensitive).' },
      { name: 'sku', in: 'query', type: 'string', description: 'Exact SKU.' },
      { name: 'category', in: 'query', type: 'string', description: 'Category ID.' },
      { name: 'status', in: 'query', type: 'string', enum: ['active', 'inactive'], description: 'Availability.' },
      { name: 'minPrice', in: 'query', type: 'number', description: 'Minimum price.' },
      { name: 'maxPrice', in: 'query', type: 'number', description: 'Maximum price.' },
      { name: 'stockBelow', in: 'query', type: 'integer', description: 'Only products with stock strictly below this number.' },
      { name: 'includeArchived', in: 'query', type: 'boolean', description: 'Include archived products.' },
      { name: 'sortBy', in: 'query', type: 'string', enum: Object.keys(SORTABLE), description: 'Sort column (default created_at).' },
      { name: 'sortOrder', in: 'query', type: 'string', enum: ['asc', 'desc'], description: 'Default desc.' },
    ],
    validators: [
      ...pageValidators,
      q('search').optional().isString().isLength({ min: 1, max: 100 }),
      q('sku').optional().isString().isLength({ min: 1, max: 100 }),
      q('category').optional().isUUID(),
      q('status').optional().isIn(['active', 'inactive']),
      q('minPrice').optional().isFloat({ min: 0 }).toFloat(),
      q('maxPrice').optional().isFloat({ min: 0 }).toFloat(),
      q('stockBelow').optional().isInt({ min: 0 }).toInt(),
      q('includeArchived').optional().isBoolean().toBoolean(),
      q('sortBy').optional().isIn(Object.keys(SORTABLE)),
      q('sortOrder').optional().isIn(['asc', 'desc']),
    ],
    handler: async (req, res) => {
      const qy = req.query as any;
      const data = await listProducts({ ...qy, ...paging(req) });
      const { currency } = await getBusinessSettings();
      ok(
        res,
        data.products.map((p: any) => S.product(p, { currency, includeCost: has(req, 'products:read_cost') })),
        { pagination: data.pagination },
      );
    },
  },
  {
    id: 'getProduct',
    method: 'get',
    path: '/products/:id',
    scope: 'products:read',
    summary: 'Read one product',
    description: 'Includes categories and image URLs.',
    idempotency: 'none',
    fields: [UUID_FIELD('id', 'Product')],
    validators: [param('id').isUUID()],
    handler: async (req, res) => ok(res, await productOut(req, await getProduct(req.params.id))),
  },
  {
    id: 'createProduct',
    method: 'post',
    path: '/products',
    scope: 'products:create',
    summary: 'Create a product',
    description: 'name, sku and price are required. initialStock (optional) is recorded as the first stock entry.',
    idempotency: 'required',
    confirmation: 'Show the product details (name, SKU, price, currency, initial stock) and ask the user to confirm.',
    fields: [...PRODUCT_BODY.map((f) => (['name', 'sku', 'price'].includes(f.name) ? { ...f, required: true } : f)), {
      name: 'initialStock',
      in: 'body',
      type: 'integer',
      description: 'Opening stock, ≥ 0.',
    }],
    validators: [...productValidators(true), body('initialStock').optional().isInt({ min: 0, max: 1_000_000_000 }).toInt()],
    handler: async (req, res) => {
      rejectUnknownKeys(req.body, KNOWN_PRODUCT_KEYS);
      const p = await createProduct({ ...productInput(req.body), stockQuantity: req.body.initialStock }, null);
      await writeAudit({ actor: actor(req), action: 'product.created', targetType: 'product', targetId: p.id, details: { sku: p.sku, via: 'ai' }, req });
      emitToStaff(EVENTS.productCreated, { productId: p.id });
      ok(res, await productOut(req, p), {}, 201);
    },
  },
  {
    id: 'updateProduct',
    method: 'patch',
    path: '/products/:id',
    scope: 'products:update',
    summary: 'Update product details',
    description: 'Send only the fields to change. Stock is not changed here; use the inventory operation.',
    idempotency: 'optional',
    confirmation: 'Show the fields that will change (old → new) and ask the user to confirm, especially for price changes.',
    fields: [UUID_FIELD('id', 'Product'), ...PRODUCT_BODY],
    validators: [param('id').isUUID(), ...productValidators(false)],
    handler: async (req, res) => {
      rejectUnknownKeys(req.body, KNOWN_PRODUCT_KEYS);
      const input = productInput(req.body);
      if (Object.values(input).every((v) => v === undefined)) throw new AppError('VALIDATION_FAILED', 'Send at least one field to change.');
      const { product } = await updateProduct(req.params.id, input, null);
      await writeAudit({
        actor: actor(req),
        action: 'product.updated',
        targetType: 'product',
        targetId: product.id,
        details: { fields: Object.keys(req.body), via: 'ai' },
        req,
      });
      emitToStaff(EVENTS.productUpdated, { productId: product.id });
      ok(res, await productOut(req, product));
    },
  },
  {
    id: 'deleteProduct',
    method: 'delete',
    path: '/products/:id',
    scope: 'products:delete',
    summary: 'Archive or delete a product',
    description:
      'Requires confirm=true. A product that appears in orders is archived (hidden, inactive) instead of deleted; the response says which happened.',
    idempotency: 'optional',
    confirmation: 'Always ask the user to confirm deletion explicitly, naming the product and SKU.',
    fields: [UUID_FIELD('id', 'Product'), { name: 'confirm', in: 'query', type: 'boolean', required: true, description: 'Must be true.' }],
    validators: [param('id').isUUID(), q('confirm').equals('true').withMessage('Add confirm=true after the user has confirmed the deletion.')],
    handler: async (req, res) => {
      const before = await getProduct(req.params.id);
      const r = await deleteProduct(req.params.id);
      await writeAudit({
        actor: actor(req),
        action: r.archived ? 'product.archived' : 'product.deleted',
        targetType: 'product',
        targetId: req.params.id,
        details: { name: r.name, sku: before.sku, via: 'ai' },
        req,
      });
      emitToStaff(EVENTS.productDeleted, { productId: req.params.id, archived: r.archived });
      ok(res, { id: req.params.id, sku: before.sku, name: r.name, result: r.archived ? 'archived' : 'deleted' });
    },
  },

  {
    id: 'listCategories',
    method: 'get',
    path: '/categories',
    scope: 'products:read',
    summary: 'List product categories',
    description: 'Active categories with their parent and number of products. Use the IDs in categoryIds when creating or updating products.',
    idempotency: 'none',
    fields: [],
    validators: [],
    handler: async (_req, res) => {
      const list = await listCategories();
      ok(res, list.map((c) => ({ id: c.id, name: c.name, slug: c.slug, parentId: c.parentId, description: c.description, productCount: c.productCount })));
    },
  },

  // ------------------------------------------------------------ orders
  {
    id: 'listOrders',
    method: 'get',
    path: '/orders',
    scope: 'orders:read',
    summary: 'List or search orders',
    description: 'Paginated, newest first by default. Customer name and e-mail are included.',
    idempotency: 'none',
    fields: [
      ...pageFields,
      { name: 'status', in: 'query', type: 'string', enum: ORDER_STATUSES, description: 'Order status.' },
      { name: 'paymentStatus', in: 'query', type: 'string', enum: PAYMENT_STATUSES, description: 'Payment status.' },
      { name: 'orderNumber', in: 'query', type: 'string', description: 'Exact order number.' },
      { name: 'customerId', in: 'query', type: 'string', description: 'Customer ID.' },
      { name: 'search', in: 'query', type: 'string', description: 'Order number, customer e-mail or name.' },
      { name: 'dateFrom', in: 'query', type: 'string', description: 'Created on or after (YYYY-MM-DD or ISO 8601).' },
      { name: 'dateTo', in: 'query', type: 'string', description: 'Created on or before; a date includes the whole day.' },
      { name: 'sortBy', in: 'query', type: 'string', enum: Object.keys(ORDER_SORTABLE), description: 'Default created_at.' },
      { name: 'sortOrder', in: 'query', type: 'string', enum: ['asc', 'desc'], description: 'Default desc.' },
    ],
    validators: [
      ...pageValidators,
      q('status').optional().isIn(ORDER_STATUSES),
      q('paymentStatus').optional().isIn(PAYMENT_STATUSES),
      q('orderNumber').optional().isString().isLength({ min: 1, max: 50 }),
      q('customerId').optional().isUUID(),
      q('search').optional().isString().isLength({ min: 1, max: 100 }),
      q('dateFrom').optional().isISO8601(),
      q('dateTo').optional().isISO8601(),
      q('sortBy').optional().isIn(Object.keys(ORDER_SORTABLE)),
      q('sortOrder').optional().isIn(['asc', 'desc']),
    ],
    handler: async (req, res) => {
      const data = await listOrders({ ...(req.query as any), ...paging(req) });
      ok(res, data.orders.map(S.orderSummary), { pagination: data.pagination });
    },
  },
  {
    id: 'getOrder',
    method: 'get',
    path: '/orders/:id',
    scope: 'orders:read',
    summary: 'Read one order by ID or order number',
    description: 'Includes items, status history and the statuses it can move to next. Customer phone and addresses are only included when the key also has customers:read.',
    idempotency: 'none',
    fields: [{ name: 'id', in: 'path', type: 'string', required: true, description: 'Order ID (UUID) or order number, e.g. ORD-20261209-1A2B3C4D.' }],
    validators: [param('id').isString().isLength({ min: 1, max: 64 })],
    handler: async (req, res) => ok(res, S.orderDetail(await getOrder(req.params.id), { includeContact: has(req, 'customers:read') })),
  },
  {
    id: 'updateOrderStatus',
    method: 'patch',
    path: '/orders/:id/status',
    scope: 'orders:update',
    summary: 'Change the status of an order',
    description:
      'Only allowed transitions are accepted (see allowedNextStatuses on the order). Payment status cannot be changed through this API. Cancelling an unshipped order returns its stock.',
    idempotency: 'optional',
    confirmation: 'Confirm the order number and the new status with the user; always confirm cancellations and refunds.',
    fields: [
      { name: 'id', in: 'path', type: 'string', required: true, description: 'Order ID (UUID) or order number.' },
      { name: 'status', in: 'body', type: 'string', required: true, enum: ORDER_STATUSES, description: 'New status.' },
      { name: 'expectedCurrentStatus', in: 'body', type: 'string', enum: ORDER_STATUSES, description: 'Recommended: the status you read. The change is refused if it has changed meanwhile.' },
      { name: 'note', in: 'body', type: 'string', description: 'Optional note stored in the status history (max 1000).' },
    ],
    validators: [
      param('id').isString().isLength({ min: 1, max: 64 }),
      body('status').isIn(ORDER_STATUSES),
      body('expectedCurrentStatus').optional().isIn(ORDER_STATUSES),
      body('note').optional().isString().isLength({ max: 1000 }),
      body('paymentStatus').not().exists().withMessage('Payment status cannot be changed through the AI API.'),
    ],
    handler: async (req, res) => {
      rejectUnknownKeys(req.body, new Set(['status', 'expectedCurrentStatus', 'note', 'paymentStatus']));
      const order = await getOrder(req.params.id);
      const r = await changeOrderStatus(order.id, { status: req.body.status, expectedCurrentStatus: req.body.expectedCurrentStatus, notes: req.body.note }, null);
      await writeAudit({
        actor: actor(req),
        action: 'order.status.changed',
        targetType: 'order',
        targetId: r.orderId,
        details: { from: r.fromStatus, to: r.toStatus, via: 'ai' },
        req,
      });
      emitToStaff(EVENTS.orderUpdated, { orderId: r.orderId, orderNumber: r.orderNumber, status: r.toStatus, paymentStatus: r.toPaymentStatus });
      ok(res, {
        id: r.orderId,
        orderNumber: r.orderNumber,
        previousStatus: r.fromStatus,
        status: r.toStatus,
        paymentStatus: r.toPaymentStatus,
        stockReturned: r.restocked.map((s) => ({ productId: s.productId, sku: s.sku, quantity: s.adjustment, newStock: s.newStock })),
      });
    },
  },

  // ------------------------------------------------------------ customers
  {
    id: 'listCustomers',
    method: 'get',
    path: '/customers',
    scope: 'customers:read',
    summary: 'List or search customers',
    description: 'Paginated. totalSpent counts paid orders in the store currency.',
    idempotency: 'none',
    fields: [...pageFields, { name: 'search', in: 'query', type: 'string', description: 'Name, e-mail or company.' }],
    validators: [...pageValidators, q('search').optional().isString().isLength({ min: 1, max: 100 })],
    handler: async (req, res) => {
      const data = await listCustomers({ ...paging(req), search: req.query.search as string | undefined });
      ok(res, data.customers.map((c: any) => S.customer({ ...c, currency: data.currency })), { pagination: data.pagination });
    },
  },
  {
    id: 'getCustomer',
    method: 'get',
    path: '/customers/:id',
    scope: 'customers:read',
    summary: 'Read one customer',
    description: 'Includes addresses and order totals.',
    idempotency: 'none',
    fields: [UUID_FIELD('id', 'Customer')],
    validators: [param('id').isUUID()],
    handler: async (req, res) => ok(res, S.customer(await getCustomer(req.params.id))),
  },
  {
    id: 'listCustomerOrders',
    method: 'get',
    path: '/customers/:id/orders',
    scope: 'customers:read',
    summary: "A customer's purchase history",
    description: 'Orders of one customer, newest first. Requires orders:read as well.',
    idempotency: 'none',
    fields: [UUID_FIELD('id', 'Customer'), ...pageFields],
    validators: [param('id').isUUID(), ...pageValidators],
    handler: async (req, res) => {
      if (!has(req, 'orders:read')) {
        throw new AppError('INSUFFICIENT_PERMISSION', 'This API key also needs the "orders:read" permission.', { requiredScope: 'orders:read' });
      }
      await assertCustomerExists(req.params.id);
      const data = await listOrders({ customerId: req.params.id, ...paging(req) });
      ok(res, data.orders.map(S.orderSummary), { pagination: data.pagination });
    },
  },

  // ------------------------------------------------------------ inventory
  {
    id: 'listInventory',
    method: 'get',
    path: '/inventory',
    scope: 'inventory:read',
    summary: 'Stock levels',
    description: 'Paginated, sorted by name. Reserved stock is not tracked separately: stock already excludes units taken by orders.',
    idempotency: 'none',
    fields: [
      ...pageFields,
      { name: 'search', in: 'query', type: 'string', description: 'Name or SKU.' },
      { name: 'stockStatus', in: 'query', type: 'string', enum: ['in_stock', 'low_stock', 'out_of_stock'], description: 'Filter.' },
    ],
    validators: [...pageValidators, q('search').optional().isString().isLength({ min: 1, max: 100 }), q('stockStatus').optional().isIn(['in_stock', 'low_stock', 'out_of_stock'])],
    handler: async (req, res) => {
      const data = await listInventory({ ...paging(req), search: req.query.search as string, stockStatus: req.query.stockStatus as any });
      ok(res, data.inventory.map(S.inventoryItem), { pagination: data.pagination });
    },
  },
  {
    id: 'listLowStock',
    method: 'get',
    path: '/inventory/low-stock',
    scope: 'inventory:read',
    summary: 'Products that need restocking',
    description: 'Active products at or below their own low-stock threshold, or strictly below `threshold` when given. Lowest stock first.',
    idempotency: 'none',
    fields: [
      { name: 'threshold', in: 'query', type: 'integer', description: 'Use this number instead of each product’s own threshold ("fewer than N units").' },
      { name: 'limit', in: 'query', type: 'integer', description: '1–500, default 100.' },
    ],
    validators: [q('threshold').optional().isInt({ min: 0, max: 1_000_000 }).toInt(), q('limit').optional().isInt({ min: 1, max: 500 }).toInt()],
    handler: async (req, res) => {
      const rows = await analytics.lowStock(req.query.threshold as unknown as number | undefined, (req.query.limit as unknown as number) || 100);
      ok(
        res,
        rows.map((r: any) => ({ ...S.inventoryItem({ ...r, is_active: true, stock_status: r.alert_level }), updatedAt: undefined })),
        { threshold: req.query.threshold ?? 'per-product', count: rows.length },
      );
    },
  },
  {
    id: 'getInventoryItem',
    method: 'get',
    path: '/inventory/:productId',
    scope: 'inventory:read',
    summary: 'Stock of one product, with recent history',
    description: 'Current stock and the last stock movements (signed changes with the resulting balance).',
    idempotency: 'none',
    fields: [UUID_FIELD('productId', 'Product'), { name: 'historyLimit', in: 'query', type: 'integer', description: 'Movements to include, 0–200 (default 20).' }],
    validators: [param('productId').isUUID(), q('historyLimit').optional().isInt({ min: 0, max: 200 }).toInt()],
    handler: async (req, res) => {
      const item = await getInventoryItem(req.params.productId);
      const n = req.query.historyLimit === undefined ? 20 : (req.query.historyLimit as unknown as number);
      const history = n > 0 ? await stockHistory(req.params.productId, n) : [];
      ok(res, { ...S.inventoryItem(item), history: history.map(S.ledgerEntry) });
    },
  },
  {
    id: 'adjustInventory',
    method: 'patch',
    path: '/inventory/:productId',
    scope: 'inventory:update',
    summary: 'Adjust stock',
    description:
      'Provide exactly one of `adjustment` (signed change, e.g. +20 received, -3 damaged) or `setTo` (counted stock). `reason` is required. Stock can never go below zero; the request is refused instead.',
    idempotency: 'required',
    confirmation: 'State the product, current stock, change and resulting stock, and ask the user to confirm.',
    fields: [
      UUID_FIELD('productId', 'Product'),
      { name: 'adjustment', in: 'body', type: 'integer', description: 'Signed change, non-zero.' },
      { name: 'setTo', in: 'body', type: 'integer', description: 'New absolute stock, ≥ 0.' },
      { name: 'reason', in: 'body', type: 'string', required: true, description: 'Why the stock changes (3–500 characters).' },
      {
        name: 'type',
        in: 'body',
        type: 'string',
        enum: ['stock_in', 'stock_out', 'adjustment', 'return', 'damage'],
        description: 'Optional classification; derived from the sign when omitted.',
      },
      { name: 'expectedCurrentStock', in: 'body', type: 'integer', description: 'Recommended with setTo: refused if stock changed since you read it.' },
    ],
    validators: [
      param('productId').isUUID(),
      body('adjustment').optional().isInt({ min: -1_000_000_000, max: 1_000_000_000 }).toInt(),
      body('setTo').optional().isInt({ min: 0, max: 1_000_000_000 }).toInt(),
      body('reason').isString().trim().isLength({ min: 3, max: 500 }),
      body('type').optional().isIn(['stock_in', 'stock_out', 'adjustment', 'return', 'damage']),
      body('expectedCurrentStock').optional().isInt({ min: 0 }).toInt(),
    ],
    handler: async (req, res) => {
      const { adjustment, setTo, reason, type, expectedCurrentStock } = req.body;
      rejectUnknownKeys(req.body, new Set(['adjustment', 'setTo', 'reason', 'type', 'expectedCurrentStock']));
      if ((adjustment === undefined) === (setTo === undefined)) throw new AppError('VALIDATION_FAILED', 'Provide exactly one of adjustment or setTo.');
      if (adjustment === 0) throw new AppError('VALIDATION_FAILED', 'adjustment must not be 0.');
      const r = await withTransaction(async (db) => {
        if (expectedCurrentStock !== undefined) {
          const cur = await db.query('SELECT stock_quantity FROM products WHERE id = $1 FOR UPDATE', [req.params.productId]);
          if (cur.rowCount && cur.rows[0].stock_quantity !== expectedCurrentStock) {
            throw new AppError('CONFLICT', `Stock is now ${cur.rows[0].stock_quantity}, not ${expectedCurrentStock}. Read it again before adjusting.`, {
              currentStock: cur.rows[0].stock_quantity,
            });
          }
        }
        const change = await applyStockChange(db, {
          productId: req.params.productId,
          ...(setTo !== undefined ? { setTo } : { delta: adjustment }),
          ...(type ? { type } : {}),
          reason,
          userId: null,
          referenceType: 'adjustment',
        });
        await writeAudit(
          {
            actor: actor(req),
            action: 'inventory.adjusted',
            targetType: 'product',
            targetId: change.productId,
            details: { delta: change.adjustment, newStock: change.newStock, reason, via: 'ai' },
            req,
          },
          db,
        );
        return change;
      });
      emitToStaff(EVENTS.productUpdated, { productId: r.productId });
      if (r.lowStock && r.adjustment < 0) emitToStaff(EVENTS.stockLow, { productId: r.productId, stockQuantity: r.newStock });
      ok(res, { productId: r.productId, sku: r.sku, name: r.name, previousStock: r.previousStock, change: r.adjustment, newStock: r.newStock, lowStock: r.lowStock });
    },
  },

  // ------------------------------------------------------------ analytics
  {
    id: 'getSalesAnalytics',
    method: 'get',
    path: '/analytics/sales',
    scope: 'analytics:read',
    summary: 'Sales over a period',
    description: 'Revenue, paid orders, average order value and a time series. One currency (store currency by default); other currencies are reported as excluded, never converted.',
    idempotency: 'none',
    fields: [
      ...periodFields,
      { name: 'groupBy', in: 'query', type: 'string', enum: ['day', 'week', 'month'], description: 'Series granularity (default day).' },
      { name: 'currency', in: 'query', type: 'string', description: 'ISO 4217 code; default store currency.' },
    ],
    validators: [...periodValidators, q('groupBy').optional().isIn(['day', 'week', 'month']), q('currency').optional().matches(/^[A-Z]{3}$/)],
    handler: async (req, res) => {
      const p = periodOf(req);
      const currency = req.query.currency as string | undefined;
      const [summary, series] = await Promise.all([analytics.salesSummary(p, currency), analytics.salesSeries(p, (req.query.groupBy as any) || 'day', currency)]);
      ok(res, { ...summary, groupBy: req.query.groupBy || 'day', series }, { definition: 'Revenue = paid or partially refunded orders that are not cancelled or refunded; tax included.' });
    },
  },
  {
    id: 'getRevenueAnalytics',
    method: 'get',
    path: '/analytics/revenue',
    scope: 'analytics:read',
    summary: 'Revenue compared with the previous period',
    description: 'Revenue, orders and average order value for the period and for the preceding period of equal length, with percentage change (null when the previous value is 0).',
    idempotency: 'none',
    fields: [...periodFields, { name: 'currency', in: 'query', type: 'string', description: 'ISO 4217 code; default store currency.' }],
    validators: [...periodValidators, q('currency').optional().matches(/^[A-Z]{3}$/)],
    handler: async (req, res) => {
      const p = periodOf(req);
      const prev = analytics.previousPeriod(p);
      const currency = req.query.currency as string | undefined;
      const [cur, before] = await Promise.all([analytics.salesSummary(p, currency), analytics.salesSummary(prev, currency)]);
      ok(res, {
        currency: cur.currency,
        current: { period: p, revenue: cur.revenue, paidOrders: cur.revenueOrders, averageOrderValue: cur.averageOrderValue, tax: cur.tax },
        previous: { period: prev, revenue: before.revenue, paidOrders: before.revenueOrders, averageOrderValue: before.averageOrderValue, tax: before.tax },
        change: {
          revenuePercent: analytics.growth(cur.revenue, before.revenue),
          paidOrdersPercent: analytics.growth(cur.revenueOrders, before.revenueOrders),
          averageOrderValuePercent: analytics.growth(cur.averageOrderValue, before.averageOrderValue),
        },
        excludedCurrencies: cur.excludedCurrencies,
      });
    },
  },
  {
    id: 'getOrderAnalytics',
    method: 'get',
    path: '/analytics/orders',
    scope: 'analytics:read',
    summary: 'Order counts by status and payment status',
    description: 'All orders created in the period, any currency.',
    idempotency: 'none',
    fields: periodFields,
    validators: periodValidators,
    handler: async (req, res) => {
      const p = periodOf(req);
      const [byStatus, byPaymentStatus] = await Promise.all([analytics.statusDistribution(p), analytics.paymentStatusDistribution(p)]);
      ok(res, { period: p, totalOrders: Object.values(byStatus).reduce((s, n) => s + n, 0), byStatus, byPaymentStatus });
    },
  },
  {
    id: 'getTopProducts',
    method: 'get',
    path: '/analytics/top-products',
    scope: 'analytics:read',
    summary: 'Best-selling products',
    description: 'Ranked by revenue (default) or by quantity, for revenue orders in the period.',
    idempotency: 'none',
    fields: [
      ...periodFields,
      { name: 'by', in: 'query', type: 'string', enum: ['revenue', 'quantity'], description: 'Ranking (default revenue).' },
      { name: 'limit', in: 'query', type: 'integer', description: '1–100, default 10.' },
      { name: 'currency', in: 'query', type: 'string', description: 'ISO 4217 code; default store currency.' },
    ],
    validators: [...periodValidators, q('by').optional().isIn(['revenue', 'quantity']), q('limit').optional().isInt({ min: 1, max: 100 }).toInt(), q('currency').optional().matches(/^[A-Z]{3}$/)],
    handler: async (req, res) => {
      const p = periodOf(req);
      const currency = (req.query.currency as string) || (await getBusinessSettings()).currency;
      const rows = await analytics.topProducts(p, { by: (req.query.by as any) || 'revenue', limit: (req.query.limit as unknown as number) || 10, currency });
      ok(
        res,
        rows.map((r: any, i: number) => ({ rank: i + 1, productId: r.id, name: r.name, sku: r.sku, quantitySold: r.quantity_sold, orders: r.orders_count, revenue: r.revenue, currency })),
        { period: p, rankedBy: req.query.by || 'revenue' },
      );
    },
  },
  {
    id: 'getLowStockAnalytics',
    method: 'get',
    path: '/analytics/low-stock',
    scope: 'analytics:read',
    summary: 'Restocking needs with sales velocity',
    description: 'Low or out-of-stock products with units sold in the period and estimated days of cover.',
    idempotency: 'none',
    fields: [...periodFields, { name: 'threshold', in: 'query', type: 'integer', description: 'Stock strictly below this number (default: each product’s own threshold).' }],
    validators: [...periodValidators, q('threshold').optional().isInt({ min: 0, max: 1_000_000 }).toInt()],
    handler: async (req, res) => {
      const p = periodOf(req);
      const [low, turnover] = await Promise.all([analytics.lowStock(req.query.threshold as unknown as number | undefined, 200), analytics.inventoryTurnover(p, 100)]);
      const sold = new Map(turnover.map((t: any) => [t.id, t]));
      ok(
        res,
        low.map((r: any) => {
          const t: any = sold.get(r.id);
          return {
            productId: r.id,
            name: r.name,
            sku: r.sku,
            stockQuantity: r.stock_quantity,
            lowStockThreshold: r.low_stock_threshold,
            stockStatus: r.alert_level,
            unitsSoldInPeriod: t?.units_sold ?? 0,
            daysOfCover: t?.daysOfCover ?? null,
          };
        }),
        { period: p },
      );
    },
  },

  // ------------------------------------------------------------ reports
  {
    id: 'getReport',
    method: 'get',
    path: '/reports/:type',
    scope: 'reports:read',
    summary: 'Generate a report',
    description: 'Types: sales, product-performance, inventory, order-status. JSON by default; format=csv returns a CSV file of the rows.',
    idempotency: 'none',
    fields: [
      { name: 'type', in: 'path', type: 'string', required: true, enum: REPORT_TYPES, description: 'Report type.' },
      { name: 'period', in: 'query', type: 'string', enum: PERIODS, description: 'Granularity for sales: daily (last 30 days), weekly (12 weeks), monthly (12 months). Default daily.' },
      ...periodFields,
      { name: 'format', in: 'query', type: 'string', enum: ['json', 'csv'], description: 'Default json.' },
    ],
    validators: [param('type').isIn(REPORT_TYPES), q('period').optional().isIn(PERIODS), ...periodValidators, q('format').optional().isIn(['json', 'csv'])],
    handler: async (req, res) => {
      const granularity = ((req.query.period as string) || 'daily') as ReportPeriod;
      const period = req.query.startDate || req.query.endDate ? periodOf(req) : defaultReportPeriod(granularity);
      const report = await buildReport(req.params.type as ReportType, period, granularity);
      if (req.query.format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${report.type}-${period.start}-to-${period.end}.csv"`);
        return res.send(toCsv(report));
      }
      ok(res, report);
    },
  },
];
