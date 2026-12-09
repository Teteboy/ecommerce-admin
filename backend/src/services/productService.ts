/**
 * Product business logic shared by the dashboard API and (from Stage 3) the AI API.
 *
 * Fixes: SEC-02 (parameterised category links), BUG-02 (detail query), BUG-09 (atomic writes,
 * unique slugs, stock changes only through the inventory ledger), D6 (archive instead of
 * destroying products that appear in orders).
 */
import { PoolClient } from 'pg';
import { query, Queryable, withTransaction } from '../config/database';
import { AppError } from '../lib/http';
import { applyStockChange, StockChangeResult } from './inventoryService';
import { getBusinessSettings } from './settingsService';
import { assertAmountFitsCurrency } from '../lib/currency';

export const PRODUCT_COLUMNS = `p.id, p.name, p.slug, p.description, p.short_description, p.sku, p.price, p.compare_price,
  p.cost_price, p.track_inventory, p.stock_quantity, p.low_stock_threshold, p.weight, p.dimensions, p.is_active,
  p.is_featured, p.is_digital, p.requires_shipping, p.seo_title, p.seo_description, p.tags, p.archived_at,
  p.created_at, p.updated_at`;

export const SORTABLE = { name: 'p.name', price: 'p.price', created_at: 'p.created_at', stock_quantity: 'p.stock_quantity', sku: 'p.sku' } as const;

export interface ProductListFilters {
  page: number;
  limit: number;
  search?: string;
  category?: string;
  sku?: string;
  status?: 'active' | 'inactive';
  includeArchived?: boolean;
  minPrice?: number;
  maxPrice?: number;
  stockBelow?: number;
  sortBy?: keyof typeof SORTABLE;
  sortOrder?: 'asc' | 'desc';
}

export async function listProducts(f: ProductListFilters) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (!f.includeArchived) where.push('p.archived_at IS NULL');
  if (f.category) where.push(`EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.category_id = $${params.push(f.category)})`);
  if (f.search) {
    const i = params.push(`%${f.search}%`);
    where.push(`(p.name ILIKE $${i} OR p.description ILIKE $${i} OR p.sku ILIKE $${i})`);
  }
  if (f.sku) where.push(`p.sku = $${params.push(f.sku)}`);
  if (f.status) where.push(`p.is_active = $${params.push(f.status === 'active')}`);
  if (f.minPrice !== undefined) where.push(`p.price >= $${params.push(f.minPrice)}`);
  if (f.maxPrice !== undefined) where.push(`p.price <= $${params.push(f.maxPrice)}`);
  if (f.stockBelow !== undefined) where.push(`p.stock_quantity < $${params.push(f.stockBelow)}`);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  // Identifiers come only from allow-lists, never from user input.
  const orderBy = SORTABLE[f.sortBy ?? 'created_at'] ?? SORTABLE.created_at;
  const direction = f.sortOrder === 'asc' ? 'ASC' : 'DESC';

  const total = (await query(`SELECT COUNT(*)::int AS n FROM products p ${whereSql}`, params)).rows[0].n;
  const rows = (
    await query(
      `SELECT ${PRODUCT_COLUMNS},
         (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order, pi.created_at LIMIT 1) AS image,
         COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.name)
                   FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = p.id), '[]'::json) AS categories
       FROM products p ${whereSql}
       ORDER BY ${orderBy} ${direction}, p.id
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, f.limit, (f.page - 1) * f.limit],
    )
  ).rows;
  return { products: rows, pagination: { page: f.page, limit: f.limit, total, pages: Math.ceil(total / f.limit) } };
}

export async function getProduct(id: string, db: Queryable = { query }) {
  const res = await db.query(
    `SELECT ${PRODUCT_COLUMNS},
       COALESCE((SELECT json_agg(json_build_object('id', pi.id, 'url', pi.image_url, 'altText', pi.alt_text,
                   'sortOrder', pi.sort_order, 'isPrimary', pi.is_primary) ORDER BY pi.is_primary DESC, pi.sort_order, pi.created_at)
                 FROM product_images pi WHERE pi.product_id = p.id), '[]'::json) AS images,
       COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name, 'slug', c.slug) ORDER BY c.name)
                 FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = p.id), '[]'::json) AS categories,
       COALESCE((SELECT json_agg(json_build_object('id', v.id, 'name', v.name, 'sku', v.sku, 'priceModifier', v.price_modifier,
                   'stockQuantity', v.stock_quantity, 'attributes', v.attributes, 'isActive', v.is_active) ORDER BY v.name)
                 FROM product_variants v WHERE v.product_id = p.id), '[]'::json) AS variants
     FROM products p WHERE p.id = $1`,
    [id],
  );
  if (!res.rowCount) throw new AppError('NOT_FOUND', 'Product not found');
  return res.rows[0];
}

export const slugify = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 200) || 'product';

async function uniqueSlug(db: PoolClient, base: string, excludeId?: string): Promise<string> {
  const res = await db.query(
    `SELECT slug FROM products WHERE (slug = $1 OR slug LIKE $1 || '-%') AND ($2::uuid IS NULL OR id <> $2::uuid)`,
    [base, excludeId ?? null],
  );
  const taken = new Set(res.rows.map((r: { slug: string }) => r.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 10_000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  throw new AppError('CONFLICT', 'Could not generate a unique slug');
}

async function setCategories(db: PoolClient, productId: string, categoryIds: string[]) {
  await db.query('DELETE FROM product_categories WHERE product_id = $1', [productId]);
  if (!categoryIds.length) return;
  const unique = Array.from(new Set(categoryIds));
  const found = await db.query('SELECT COUNT(*)::int AS n FROM categories WHERE id = ANY($1::uuid[])', [unique]);
  if (found.rows[0].n !== unique.length) throw new AppError('VALIDATION_FAILED', 'One or more categories do not exist.');
  await db.query('INSERT INTO product_categories (product_id, category_id) SELECT $1, unnest($2::uuid[])', [productId, unique]);
}

export interface ProductInput {
  name?: string;
  sku?: string;
  price?: number;
  comparePrice?: number | null;
  costPrice?: number | null;
  description?: string | null;
  shortDescription?: string | null;
  categoryIds?: string[];
  stockQuantity?: number;
  lowStockThreshold?: number;
  isActive?: boolean;
  isFeatured?: boolean;
  weight?: number | null;
  dimensions?: Record<string, unknown> | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  tags?: string[];
}

const COLUMN_MAP: Record<string, string> = {
  name: 'name',
  sku: 'sku',
  price: 'price',
  comparePrice: 'compare_price',
  costPrice: 'cost_price',
  description: 'description',
  shortDescription: 'short_description',
  lowStockThreshold: 'low_stock_threshold',
  isActive: 'is_active',
  isFeatured: 'is_featured',
  weight: 'weight',
  dimensions: 'dimensions',
  seoTitle: 'seo_title',
  seoDescription: 'seo_description',
  tags: 'tags',
};

async function assertSkuFree(db: PoolClient, sku: string, excludeId?: string) {
  const r = await db.query('SELECT 1 FROM products WHERE sku = $1 AND ($2::uuid IS NULL OR id <> $2::uuid)', [sku, excludeId ?? null]);
  if (r.rowCount) throw new AppError('CONFLICT', 'SKU already exists');
}

/** Prices must fit the store currency: whole francs for XAF, cents for EUR (Stage 7). */
async function assertPricesFitCurrency(db: Queryable, input: ProductInput): Promise<{ currency: string; defaultLowStockThreshold: number }> {
  const business = await getBusinessSettings(db);
  assertAmountFitsCurrency('price', input.price, business.currency);
  assertAmountFitsCurrency('comparePrice', input.comparePrice, business.currency);
  assertAmountFitsCurrency('costPrice', input.costPrice, business.currency);
  return business;
}

export async function createProduct(input: ProductInput, userId: string | null) {
  if (!input.name || !input.sku || input.price === undefined) throw new AppError('VALIDATION_FAILED', 'name, sku and price are required');
  return withTransaction(async (db) => {
    const { defaultLowStockThreshold } = await assertPricesFitCurrency(db, input);
    await assertSkuFree(db, input.sku!);
    const slug = await uniqueSlug(db, slugify(input.name!));
    const res = await db.query(
      `INSERT INTO products (name, slug, sku, price, compare_price, cost_price, description, short_description,
         stock_quantity, low_stock_threshold, is_active, is_featured, weight, dimensions, seo_title, seo_description, tags)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, COALESCE($9::int, $17::int), COALESCE($10, true), COALESCE($11, false), $12, $13::jsonb, $14, $15, COALESCE($16, '{}'::text[]))
       RETURNING id`,
      [
        input.name, slug, input.sku, input.price, input.comparePrice ?? null, input.costPrice ?? null,
        input.description ?? null, input.shortDescription ?? null, input.lowStockThreshold ?? null,
        input.isActive ?? null, input.isFeatured ?? null, input.weight ?? null,
        input.dimensions ? JSON.stringify(input.dimensions) : null, input.seoTitle ?? null, input.seoDescription ?? null, input.tags ?? null,
        defaultLowStockThreshold,
      ],
    );
    const id: string = res.rows[0].id;
    if (input.categoryIds) await setCategories(db, id, input.categoryIds);
    // Opening stock is recorded in the ledger like any other stock change.
    if (input.stockQuantity) {
      await applyStockChange(db, { productId: id, delta: input.stockQuantity, type: 'stock_in', reason: 'Opening stock', userId, referenceType: 'product_edit' });
    }
    return getProduct(id, db);
  });
}

export async function updateProduct(id: string, input: ProductInput, userId: string | null) {
  return withTransaction(async (db) => {
    const existing = await db.query('SELECT id, name FROM products WHERE id = $1 FOR UPDATE', [id]);
    if (!existing.rowCount) throw new AppError('NOT_FOUND', 'Product not found');
    await assertPricesFitCurrency(db, input);
    if (input.sku !== undefined) await assertSkuFree(db, input.sku, id);

    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [key, column] of Object.entries(COLUMN_MAP)) {
      const value = (input as Record<string, unknown>)[key];
      if (value === undefined) continue;
      const v = key === 'dimensions' && value !== null ? JSON.stringify(value) : value;
      sets.push(`${column} = $${params.push(v)}${key === 'dimensions' ? '::jsonb' : ''}`);
    }
    if (input.name !== undefined && input.name !== existing.rows[0].name) {
      sets.push(`slug = $${params.push(await uniqueSlug(db, slugify(input.name), id))}`);
    }
    if (sets.length) await db.query(`UPDATE products SET ${sets.join(', ')} WHERE id = $${params.push(id)}`, params);
    if (input.categoryIds !== undefined) await setCategories(db, id, input.categoryIds);

    let stock: StockChangeResult | null = null;
    if (input.stockQuantity !== undefined) {
      stock = await applyStockChange(db, { productId: id, setTo: input.stockQuantity, reason: 'Edited on product form', userId, referenceType: 'product_edit' });
    }
    return { product: await getProduct(id, db), stock };
  });
}

/** D6: products that appear in orders are archived; others are deleted. */
export async function deleteProduct(id: string): Promise<{ archived: boolean; name: string; imageFiles: string[] }> {
  return withTransaction(async (db) => {
    const p = await db.query('SELECT id, name FROM products WHERE id = $1 FOR UPDATE', [id]);
    if (!p.rowCount) throw new AppError('NOT_FOUND', 'Product not found');
    const referenced = await db.query('SELECT 1 FROM order_items WHERE product_id = $1 LIMIT 1', [id]);
    if (referenced.rowCount) {
      await db.query('UPDATE products SET is_active = false, archived_at = COALESCE(archived_at, CURRENT_TIMESTAMP) WHERE id = $1', [id]);
      return { archived: true, name: p.rows[0].name, imageFiles: [] };
    }
    const images = await db.query('SELECT image_url FROM product_images WHERE product_id = $1', [id]);
    await db.query('DELETE FROM products WHERE id = $1', [id]);
    const imageFiles = images.rows.map((r: { image_url: string }) => r.image_url.replace(/^\/uploads\//, ''));
    return { archived: false, name: p.rows[0].name, imageFiles };
  });
}

export async function addProductImages(productId: string, images: { url: string; altText: string }[]) {
  return withTransaction(async (db) => {
    const p = await db.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [productId]);
    if (!p.rowCount) throw new AppError('NOT_FOUND', 'Product not found');
    const hasPrimary = (await db.query('SELECT 1 FROM product_images WHERE product_id = $1 AND is_primary', [productId])).rowCount;
    const maxSort = (await db.query('SELECT COALESCE(MAX(sort_order), -1)::int AS m FROM product_images WHERE product_id = $1', [productId])).rows[0].m;
    const inserted = [];
    for (const [i, img] of images.entries()) {
      const r = await db.query(
        `INSERT INTO product_images (product_id, image_url, alt_text, sort_order, is_primary) VALUES ($1, $2, $3, $4, $5)
         RETURNING id, image_url AS url, alt_text AS "altText", sort_order AS "sortOrder", is_primary AS "isPrimary"`,
        [productId, img.url, img.altText.slice(0, 255), maxSort + 1 + i, !hasPrimary && i === 0],
      );
      inserted.push(r.rows[0]);
    }
    return inserted;
  });
}
