import { describe, expect, it } from 'vitest'
import { parseSchema } from './parse'
import { applyEdits, renameTable, tableAt, type SourceFile } from './rename'

const file = (text: string): SourceFile => ({ path: 'a.yml', text })
const rename = (text: string, from: string, to: string) => {
  const result = renameTable([file(text)], from, to)
  if ('error' in result) return result.error.key
  return applyEdits(text, result.edits[0])
}

const yaml = `# products are sold
_partials:
  owned:
    product_id: int > products.id
_groups:
  shop: [products, order_products]
  other:
    tables:
      - "items"
products:  # keep
  _alias: p
  id: int pk
  name: string = '> products.id'
  parent: int? > products.id delete:cascade
items:
  id: int pk
  product_id:
    type: int > products.id
    note: see products.id
  by_alias: int > p.id
order_products:
  _use: owned
  a: int
  b: int
  _refs:
    - (a, b) > products.(id, name)
`

describe('renameTable', () => {
  it('changes every place that names the table, and nothing else', () => {
    const out = rename(yaml, 'products', 'goods')
    expect(out).toBe(yaml
      .replace('int > products.id\n_groups', 'int > goods.id\n_groups')
      .replace('[products, order', '[goods, order')
      .replace('products:  # keep', 'goods:  # keep')
      .replace("int? > products.id", 'int? > goods.id')
      .replace('type: int > products.id', 'type: int > goods.id')
      .replace('> products.(id', '> goods.(id'))
    expect(parseSchema(out).errors).toEqual(parseSchema(yaml).errors)
  })

  it('quotes a name with spaces inside relations only', () => {
    const out = rename('a:\n  id: int pk\nb:\n  x: int > a.id\n', 'a', 'my goods')
    expect(out).toContain('my goods:\n  id: int pk')
    expect(out).toContain('> "my goods".id')
  })

  it('handles schema names', () => {
    const out = rename('shop.items:\n  id: int pk\nb:\n  x: int > shop.items.id\n', 'shop.items', 'shop.goods')
    expect(out).toBe('shop.goods:\n  id: int pk\nb:\n  x: int > shop.goods.id\n')
  })

  it.each([
    ['nothing', 'x', 'rename.noTable'],
    ['products', 'items', 'rename.taken'],
    ['products', 'p', 'rename.taken'],
    ['products', 'a.b.c', 'rename.invalid'],
    ['products', '_groups', 'rename.invalid'],
    ['products', 'a: b', 'rename.invalid'],
    ['products', '-x', 'rename.invalid'],
  ])('refuses %s -> %s', (from, to, key) => {
    expect(rename(yaml, from, to)).toBe(key)
  })

  it('finds the table under the cursor, also through its alias', () => {
    const at = (text: string) => tableAt([file(yaml)], 0, yaml.indexOf(text))?.table
    expect(at('products:  #')).toBe('products')
    expect(at('p.id')).toBe('products')
    expect(at('order_products:\n')).toBe('order_products')
    expect(at('id: int pk')).toBeUndefined()
  })
})

/** Every way to write a name; each result must read, and renaming back must restore the file. */
describe('renameTable, any way of writing', () => {
  const hostile = `User:
  id: int pk
order-items:
  id: int pk
  _id: int > User.id
  _owner:
    type: "int > User.id"
  quoted: 'int > User.id'
  flow: {type: "int > User.id", note: n}
  word: string = 'no > User.id'
  _refs:
    - "(id) > User.(id)"
_groups:
  g: ["User"]
  h:
    tables: [order-items]
`
  const links = (text: string) => parseSchema(text).refs.map((r) => `${r.from.table} ${r.to.table}`)

  it.each(['User', 'order-items'])('renames %s and back', (table) => {
    for (const name of ['plain', 'with space', 'with-hyphen', 'shop.moved']) {
      const there = rename(hostile, table, name)
      const schema = parseSchema(there)
      expect(schema.errors, there).toEqual([])
      expect(links(there)).toEqual(links(hostile).map((l) => l.split(' ').map((t) => (t === table ? name : t)).join(' ')))
      expect(schema.groups.flatMap((g) => g.tables)).toContain(name)
      expect(rename(there, name, table)).toBe(hostile)
    }
  })
})
