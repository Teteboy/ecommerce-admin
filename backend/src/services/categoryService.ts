/**
 * Product categories (Stage 7). The original application had only a read-only list of categories
 * seeded for its first customer; stores now create and manage their own.
 *
 * Rules:
 *  - names are unique among categories with the same parent (case-insensitive);
 *  - slugs are generated from the name and unique;
 *  - a category cannot be its own ancestor (no cycles), and nesting is limited to 3 levels;
 *  - a category that products or sub-categories still use cannot be deleted: deactivate it, or
 *    move them first.
 */
import { PoolClient } from 'pg';
import { query, Queryable, withTransaction } from '../config/database';
import { AppError } from '../lib/http';

export interface CategoryInput {
  name?: string;
  description?: string | null;
  parentId?: string | null;
  isActive?: boolean;
  sortOrder?: number;
}

const MAX_DEPTH = 3;

export function slugify(name: string): string {
  return (
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'category'
  );
}

const serialize = (r: any) => ({
  id: r.id,
  name: r.name,
  slug: r.slug,
  description: r.description,
  parentId: r.parent_id,
  isActive: r.is_active,
  sortOrder: r.sort_order,
  productCount: Number(r.product_count ?? 0),
  childCount: Number(r.child_count ?? 0),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export type Category = ReturnType<typeof serialize>;

const SELECT = `
  SELECT c.id, c.name, c.slug, c.description, c.parent_id, c.is_active, c.sort_order, c.created_at, c.updated_at,
         (SELECT COUNT(*) FROM product_categories pc JOIN products p ON p.id = pc.product_id
           WHERE pc.category_id = c.id AND p.archived_at IS NULL) AS product_count,
         (SELECT COUNT(*) FROM categories k WHERE k.parent_id = c.id) AS child_count
  FROM categories c`;

// Language-aware ordering: "Épicerie" sorts with E, not after Z as a byte comparison would.
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export async function listCategories(opts: { includeInactive?: boolean } = {}): Promise<Category[]> {
  const res = await query(`${SELECT} ${opts.includeInactive ? '' : 'WHERE c.is_active = true'}`);
  return res.rows.map(serialize).sort((a, b) => a.sortOrder - b.sortOrder || collator.compare(a.name, b.name));
}

export async function getCategory(id: string, db: Queryable = { query }): Promise<Category> {
  const res = await db.query(`${SELECT} WHERE c.id = $1`, [id]);
  if (!res.rowCount) throw new AppError('NOT_FOUND', 'Category not found');
  return serialize(res.rows[0]);
}

async function assertNameFree(db: PoolClient, name: string, parentId: string | null, excludeId?: string) {
  const r = await db.query(
    `SELECT 1 FROM categories WHERE lower(name) = lower($1) AND parent_id IS NOT DISTINCT FROM $2::uuid AND ($3::uuid IS NULL OR id <> $3::uuid)`,
    [name, parentId, excludeId ?? null],
  );
  if (r.rowCount) throw new AppError('CONFLICT', `A category named "${name}" already exists at this level.`);
}

async function uniqueSlug(db: PoolClient, base: string, excludeId?: string): Promise<string> {
  const r = await db.query(`SELECT slug FROM categories WHERE (slug = $1 OR slug LIKE $1 || '-%') AND ($2::uuid IS NULL OR id <> $2::uuid)`, [base, excludeId ?? null]);
  const taken = new Set(r.rows.map((x: { slug: string }) => x.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 10_000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  throw new AppError('CONFLICT', 'Could not generate a unique slug');
}

/** Depth of a category (1 = top level), walking up the parents; detects cycles. */
async function depthOf(db: PoolClient, id: string): Promise<{ depth: number; ancestors: Set<string> }> {
  const ancestors = new Set<string>();
  let current: string | null = id;
  while (current) {
    if (ancestors.has(current)) break;
    ancestors.add(current);
    const r: { rowCount: number | null; rows: { parent_id: string | null }[] } = await db.query('SELECT parent_id FROM categories WHERE id = $1', [current]);
    if (!r.rowCount) throw new AppError('VALIDATION_FAILED', 'The parent category does not exist.', [{ field: 'parentId', message: 'Unknown category' }]);
    current = r.rows[0].parent_id;
  }
  return { depth: ancestors.size, ancestors };
}

async function subtreeHeight(db: PoolClient, id: string): Promise<number> {
  const r = await db.query(
    `WITH RECURSIVE t(id, lvl) AS (SELECT id, 1 FROM categories WHERE id = $1
       UNION ALL SELECT c.id, t.lvl + 1 FROM categories c JOIN t ON c.parent_id = t.id WHERE t.lvl < 10)
     SELECT MAX(lvl)::int AS h FROM t`,
    [id],
  );
  return r.rows[0].h ?? 1;
}

async function checkParent(db: PoolClient, parentId: string | null, selfId?: string) {
  if (!parentId) return;
  if (parentId === selfId) throw new AppError('VALIDATION_FAILED', 'A category cannot be its own parent.', [{ field: 'parentId', message: 'Choose another category' }]);
  const { depth, ancestors } = await depthOf(db, parentId);
  if (selfId && ancestors.has(selfId)) {
    throw new AppError('VALIDATION_FAILED', 'A category cannot be placed inside one of its own sub-categories.', [{ field: 'parentId', message: 'Choose another category' }]);
  }
  const height = selfId ? await subtreeHeight(db, selfId) : 1;
  if (depth + height > MAX_DEPTH) {
    throw new AppError('VALIDATION_FAILED', `Categories can be nested at most ${MAX_DEPTH} levels deep.`, [{ field: 'parentId', message: 'Too deep' }]);
  }
}

export async function createCategory(input: CategoryInput): Promise<Category> {
  const name = input.name!.trim();
  return withTransaction(async (db) => {
    const parentId = input.parentId ?? null;
    await checkParent(db, parentId);
    await assertNameFree(db, name, parentId);
    const slug = await uniqueSlug(db, slugify(name));
    const r = await db.query(
      `INSERT INTO categories (name, slug, description, parent_id, is_active, sort_order)
       VALUES ($1, $2, $3, $4, COALESCE($5, true), COALESCE($6, 0)) RETURNING id`,
      [name, slug, input.description?.trim() || null, parentId, input.isActive ?? null, input.sortOrder ?? null],
    );
    return getCategory(r.rows[0].id, db);
  });
}

export async function updateCategory(id: string, input: CategoryInput): Promise<Category> {
  return withTransaction(async (db) => {
    const existing = await db.query('SELECT id, name, parent_id FROM categories WHERE id = $1 FOR UPDATE', [id]);
    if (!existing.rowCount) throw new AppError('NOT_FOUND', 'Category not found');
    const cur = existing.rows[0];
    const name = input.name !== undefined ? input.name.trim() : cur.name;
    const parentId = input.parentId !== undefined ? input.parentId : cur.parent_id;
    if (input.parentId !== undefined) await checkParent(db, parentId, id);
    if (input.name !== undefined || input.parentId !== undefined) await assertNameFree(db, name, parentId, id);

    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.name !== undefined) {
      sets.push(`name = $${params.push(name)}`);
      if (name !== cur.name) sets.push(`slug = $${params.push(await uniqueSlug(db, slugify(name), id))}`);
    }
    if (input.description !== undefined) sets.push(`description = $${params.push(input.description?.trim() || null)}`);
    if (input.parentId !== undefined) sets.push(`parent_id = $${params.push(parentId)}`);
    if (input.isActive !== undefined) sets.push(`is_active = $${params.push(input.isActive)}`);
    if (input.sortOrder !== undefined) sets.push(`sort_order = $${params.push(input.sortOrder)}`);
    if (sets.length) await db.query(`UPDATE categories SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = $${params.push(id)}`, params);
    return getCategory(id, db);
  });
}

export async function deleteCategory(id: string): Promise<{ name: string }> {
  return withTransaction(async (db) => {
    const c = await getCategory(id, db);
    const used = await db.query('SELECT COUNT(*)::int AS n FROM product_categories WHERE category_id = $1', [id]);
    if (used.rows[0].n > 0 || c.childCount > 0) {
      throw new AppError(
        'CONFLICT',
        `"${c.name}" is still used by ${used.rows[0].n} product(s) and ${c.childCount} sub-categor${c.childCount === 1 ? 'y' : 'ies'}. Move them first, or deactivate the category instead.`,
        { products: used.rows[0].n, subcategories: c.childCount },
      );
    }
    await db.query('DELETE FROM categories WHERE id = $1', [id]);
    return { name: c.name };
  });
}
