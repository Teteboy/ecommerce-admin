/** Helpers for showing nested product categories as an indented list. */

export interface CategoryLike {
  id: string
  name: string
  parentId: string | null
  sortOrder?: number
}

export interface CategoryRow<T extends CategoryLike> {
  category: T
  depth: number
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
const byOrderThenName = (a: CategoryLike, b: CategoryLike) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || collator.compare(a.name, b.name)

/**
 * Depth-first order: each category followed by its sub-categories, with its depth (0 = top level).
 * Categories whose parent is missing from the list (e.g. an inactive parent that is hidden) are
 * shown at the top level. When `search` is given, matching categories are kept together with their
 * ancestors, so the result still reads as a tree.
 */
export function categoryTree<T extends CategoryLike>(list: T[], opts: { search?: string | null }): CategoryRow<T>[] {
  const ids = new Set(list.map((c) => c.id))
  const children = new Map<string | null, T[]>()
  for (const c of list) {
    const parent = c.parentId && ids.has(c.parentId) ? c.parentId : null
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent)!.push(c)
  }
  for (const group of children.values()) group.sort(byOrderThenName)

  const rows: CategoryRow<T>[] = []
  const seen = new Set<string>()
  const walk = (parent: string | null, depth: number) => {
    for (const c of children.get(parent) ?? []) {
      if (seen.has(c.id)) continue // defensive: never loop on bad data
      seen.add(c.id)
      rows.push({ category: c, depth })
      walk(c.id, depth + 1)
    }
  }
  walk(null, 0)

  const term = opts.search?.trim().toLocaleLowerCase()
  if (!term) return rows
  const byId = new Map(list.map((c) => [c.id, c]))
  const keep = new Set<string>()
  for (const c of list) {
    if (!c.name.toLocaleLowerCase().includes(term)) continue
    let cur: T | undefined = c
    while (cur && !keep.has(cur.id)) {
      keep.add(cur.id)
      cur = cur.parentId ? byId.get(cur.parentId) : undefined
    }
  }
  return rows.filter((r) => keep.has(r.category.id))
}
