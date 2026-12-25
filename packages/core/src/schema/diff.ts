// What changed in the database between two schemas. Layout, colours, groups,
// sticky notes and sample rows are not part of the database and are ignored.
import { isConstraint } from '../convert/relational'
import { isExpression, quoteName } from './names'
import type { Column, Index, Ref, Schema, Table } from './model'

export type ChangeKind = 'added' | 'removed' | 'changed'
export type ChangedObject = 'table' | 'column' | 'index' | 'check' | 'relation' | 'enum'
export type ChangedField = 'type' | 'nullable' | 'pk' | 'unique' | 'default' | 'check' | 'note' | 'actions' | 'values'

export interface FieldChange {
  field: ChangedField
  /** empty when there was nothing */
  from: string
  to: string
}

export interface Change {
  kind: ChangeKind
  object: ChangedObject
  /** table, table.column, or what identifies the object, as written in a schema */
  name: string
  /** only for "changed" */
  fields: FieldChange[]
}

export function diffSchemas(before: Schema, after: Schema): Change[] {
  const changes: Change[] = []
  const add = (kind: ChangeKind, object: ChangedObject, name: string, fields: FieldChange[] = []) => changes.push({ kind, object, name, fields })

  /** Items of both sides matched by key; `compare` lists what differs in a pair. */
  function match<T>(object: ChangedObject, old: Map<string, T>, next: Map<string, T>, label: (item: T) => string, compare: (a: T, b: T) => FieldChange[] = () => []) {
    for (const [key, item] of old) if (!next.has(key)) add('removed', object, label(item))
    for (const [key, item] of next) {
      const previous = old.get(key)
      if (previous === undefined) add('added', object, label(item))
      else {
        const fields = compare(previous, item)
        if (fields.length) add('changed', object, label(item), fields)
      }
    }
  }

  const byName = <T extends { name: string }>(items: T[]) => new Map(items.map((item) => [item.name, item]))
  const oldTables = byName(before.tables)
  const newTables = byName(after.tables)

  match('enum', enums(before), enums(after), (e) => e.name, (a, b) => differences([['values', a.values.join(', '), b.values.join(', ')]]))
  match('table', oldTables, newTables, (t) => quoteName(t.name), (a, b) => differences([['note', a.note, b.note]]))

  // the parts of a table that exists on both sides
  for (const [name, table] of newTables) {
    const previous = oldTables.get(name)
    if (!previous) continue
    const path = (part: string) => `${quoteName(name)}.${part}`
    const oldUnique = uniqueColumns(previous)
    const newUnique = uniqueColumns(table)
    match('column', byName(previous.columns), byName(table.columns), (c) => path(c.name), (a, b) => differences([
      ['type', columnType(a), columnType(b)],
      ['nullable', flag(a.nullable && !a.pk), flag(b.nullable && !b.pk)],
      ['pk', flag(a.pk), flag(b.pk)],
      ['unique', flag(oldUnique.has(a.name)), flag(newUnique.has(b.name))],
      ['default', a.def ?? '', b.def ?? ''],
      ['check', a.check ?? '', b.check ?? ''],
      ['note', a.note ?? '', b.note ?? ''],
    ]))
    match('index', indexes(previous), indexes(table), (i) => `${quoteName(name)} ${describeIndex(i)}`)
    const checks = (t: Table) => new Map(t.checks.map((c) => [c, c]))
    match('check', checks(previous), checks(table), (c) => `${quoteName(name)} (${c})`)
  }

  match('relation', relations(before), relations(after), (r) => r.text, (a, b) => differences([['actions', a.actions, b.actions]]))
  return changes
}

const flag = (on: boolean) => (on ? 'yes' : 'no')

const differences = (fields: [ChangedField, string, string][]): FieldChange[] =>
  fields.filter(([, from, to]) => from !== to).map(([field, from, to]) => ({ field, from, to }))

/** A type alias stands for its base type; an enum is compared by name, its values separately. */
const columnType = (c: Column) => (c.enum ? c.type : (c.base ?? c.type))

const enums = (schema: Schema) =>
  new Map(schema.tables.flatMap((t) => t.columns).flatMap((c) => (c.enum ? [[c.enum.name, c.enum] as const] : [])))

/** A one-column unique index says the same as "unique" on the column. */
const isColumnUnique = (i: Index) => i.columns.length === 1 && isConstraint(i) && !isExpression(i.columns[0])

const uniqueColumns = (t: Table) =>
  new Set([...t.columns.filter((c) => c.unique && !c.pk).map((c) => c.name), ...t.indexes.filter(isColumnUnique).map((i) => i.columns[0])])

const indexes = (t: Table) =>
  new Map(t.indexes.filter((i) => !isColumnUnique(i) || i.name).map((i) => [describeIndex(i), i]))

function describeIndex({ columns, unique, type, name, where }: Index) {
  return [unique && 'unique', `(${columns.join(', ')})`, type && type !== 'btree' && `using ${type}`, name && `named ${name}`, where && `where ${where}`]
    .filter(Boolean).join(' ')
}

/** Keyed by the two ends, so that "a > b" and "b < a" are one relation. */
function relations(schema: Schema) {
  const end = (e: Ref['from']) => `${quoteName(e.table)}.${e.columns.length > 1 ? `(${e.columns.join(', ')})` : e.columns[0]}`
  return new Map(schema.refs.map((r) => {
    let [from, op, to] = [end(r.from), r.op, end(r.to)]
    if (op === '<') [from, op, to] = [to, '>', from]
    else if (op === '<>' && to < from) [from, to] = [to, from]
    const text = `${from} ${op} ${to}`
    const actions = [r.onDelete && `delete:${r.onDelete.replace(' ', '-')}`, r.onUpdate && `update:${r.onUpdate.replace(' ', '-')}`].filter(Boolean).join(' ')
    return [text, { text, actions }]
  }))
}
