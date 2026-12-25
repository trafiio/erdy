// The relational form of a schema, shared by every exporter: relations become
// foreign keys, unique constraints and junction tables.
import type { Warn } from '../messages'
import { isExpression, splitName } from '../schema/names'
import type { Index, Ref, Schema, Table } from '../schema/model'
import { hash, plainInteger, type ForeignKey, type End, type SqlColumn } from './sql/sql-types'

export interface LoweredTable {
  name: string
  note: string
  columns: SqlColumn[]
  indexes: Table['indexes']
  checks: string[]
  pk: string[]
  uniques: { columns: string[]; name?: string }[]
  records: NonNullable<Table['records']>
}

/** btree is what every database builds by default. */
export const specialType = (index: Index) => (index.type && index.type !== 'btree' ? index.type : undefined)
/** Only such a unique index can be written as a constraint. */
export const isConstraint = (index: Index) => index.unique && !index.where && !specialType(index) && !index.columns.some(isExpression)
export const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))
export const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
export const isKey = (t: LoweredTable, cols: string[]) => (t.pk.length && sameSet(t.pk, cols)) || t.uniques.some((u) => sameSet(u.columns, cols))

export function lower(schema: Schema, warn: Warn): { tables: Map<string, LoweredTable>; fks: ForeignKey[] } {
  const tables = new Map(schema.tables.map((t): [string, LoweredTable] => [t.name, {
    name: t.name,
    note: t.note,
    columns: t.columns.map((c) => ({ ...c })),
    indexes: t.indexes,
    checks: t.checks,
    pk: t.columns.filter((c) => c.pk).map((c) => c.name),
    records: t.records ?? [],
    uniques: [
      ...t.columns.filter((c) => c.unique && !c.pk).map((c) => ({ columns: [c.name] })),
      ...t.indexes.filter(isConstraint),
    ],
  }]))

  const fks: ForeignKey[] = []
  // copies, since the order of the columns may change below
  const link = (child: End, parent: End, ref: Ref) => fks.push({ child: { table: child.table, columns: child.columns }, parent: { table: parent.table, columns: parent.columns }, ref })
  for (const ref of schema.refs) {
    const { op, from, to } = ref
    if (op === '>') link(from, to, ref)
    else if (op === '<') link(to, from, ref)
    else if (op === '-') {
      const t = tables.get(from.table)!
      if (!isKey(t, from.columns)) t.uniques.push({ columns: from.columns })
      link(from, to, ref)
    } else {
      // many-to-many: junction table in the schema of the left table
      const [space, left] = splitName(from.table)
      let junction = `${space ? `${space}.` : ''}${left}_${splitName(to.table)[1]}`
      while (tables.has(junction)) junction += '_link'
      const used = new Set<string>()
      const sides = [from, to].map((end) => {
        const columns = end.columns.map((c) => {
          let id = `${splitName(end.table)[1]}_${c}`
          while (used.has(id)) id += '_2'
          used.add(id)
          return id
        })
        return { columns, end }
      })
      tables.set(junction, {
        name: junction, note: '', indexes: [], checks: [], uniques: [], records: [], pk: [...used],
        columns: sides.flatMap(({ columns, end }) => end.columns.map((c, i) => {
          const source = tables.get(end.table)!.columns.find((x) => x.name === c)!
          const type = plainInteger(source.type)
          return { name: columns[i], type, base: source.base, enum: source.enum, nullable: false, def: null }
        })),
      })
      for (const { columns, end } of sides) link({ table: junction, columns }, end, ref)
      warn('export.junction', { from: from.table, to: to.table, table: junction })
    }
  }
  // MySQL and DuckDB want the columns of a foreign key in the order of the key
  for (const { child, parent } of fks) {
    const table = tables.get(parent.table)
    const key = table && [table.pk, ...table.uniques.map((u) => u.columns)].find((k) => sameSet(k, parent.columns))
    if (!key || sameList(key, parent.columns) || child.columns.length !== key.length) continue
    const own = key.map((column) => child.columns[parent.columns.indexOf(column)])
    Object.assign(child, { columns: own })
    Object.assign(parent, { columns: [...key] })
  }
  return { tables, fks }
}

/** Constraint names short and unique enough for every database. */
export function namer(max: number, plain: (name: string) => string = (name) => name) {
  const used = new Set<string>()
  return (...parts: string[]) => {
    let name = plain(parts.join('_').replace(/[^\p{L}\p{N}_]/gu, '_'))
    if (name.length > max || used.has(name.toLowerCase())) {
      const tail = hash(`${parts.join('.')}#${used.size}`).slice(0, 6)
      name = `${name.slice(0, max - tail.length - 1)}_${tail}`
    }
    used.add(name.toLowerCase())
    return name
  }
}

/** A table reached by two cascade paths, or through a cycle. */
export function reachedTwice(fks: ForeignKey[]) {
  const next = new Map<string, string[]>()
  for (const { child, parent, ref } of fks) {
    if (![ref.onDelete, ref.onUpdate].some((a) => a && a !== 'no action' && a !== 'restrict')) continue
    next.set(parent.table, [...(next.get(parent.table) ?? []), child.table])
  }
  for (const start of next.keys()) {
    const seen = new Set([start])
    const stack = [start]
    while (stack.length)
      for (const t of next.get(stack.pop()!) ?? []) {
        if (seen.has(t)) return t
        seen.add(t)
        stack.push(t)
      }
  }
  return null
}

/** Referenced tables before the ones pointing at them; cyclic holds the keys that close a circle. */
export function parentsFirst(tables: Map<string, LoweredTable>, fks: ForeignKey[]) {
  const order: LoweredTable[] = []
  const cyclic = new Set<ForeignKey>()
  const state = new Map<string, 'open' | 'done'>()
  const visit = (name: string) => {
    state.set(name, 'open')
    for (const fk of fks) {
      const parent = fk.parent.table
      if (fk.child.table !== name || parent === name) continue
      if (state.get(parent) === 'open') cyclic.add(fk)
      else if (!state.has(parent)) visit(parent)
    }
    state.set(name, 'done')
    order.push(tables.get(name)!)
  }
  for (const name of tables.keys()) if (!state.has(name)) visit(name)
  return { order, cyclic }
}
