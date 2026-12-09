import { describe, expect, it } from 'vitest'
import { categoryTree } from './categories'

const c = (id: string, name: string, parentId: string | null = null, sortOrder = 0) => ({ id, name, parentId, sortOrder })
const list = [c('d', 'Drinks'), c('r', 'Rice', 'f'), c('f', 'Épicerie'), c('j', 'Juice', 'd'), c('b', 'Basmati', 'r'), c('o', 'Orphan', 'missing')]

describe('categoryTree', () => {
  it('lists parents before their children, alphabetically with accents handled', () => {
    expect(categoryTree(list, {}).map((r) => `${r.depth}:${r.category.name}`)).toEqual(['0:Drinks', '1:Juice', '0:Épicerie', '1:Rice', '2:Basmati', '0:Orphan'])
  })
  it('respects sort order before names', () => {
    expect(categoryTree([c('a', 'A', null, 2), c('z', 'Z', null, 1)], {}).map((r) => r.category.name)).toEqual(['Z', 'A'])
  })
  it('keeps the ancestors of search matches', () => {
    expect(categoryTree(list, { search: 'basm' }).map((r) => r.category.name)).toEqual(['Épicerie', 'Rice', 'Basmati'])
    expect(categoryTree(list, { search: 'zzz' })).toEqual([])
  })
  it('does not loop on cyclic data', () => {
    const rows = categoryTree([c('x', 'X', 'y'), c('y', 'Y', 'x')], {})
    expect(rows.length).toBeLessThanOrEqual(2)
  })
})
