import { parseDocument, LineCounter, isMap, isScalar, isSeq, type Document, type Node, type Pair, type ParsedNode, type YAMLMap } from 'yaml'
import { msg, type Message } from '../messages'
import { parseTypes, applyType, type ReportError } from './custom-types'
import { parseColumn, takeActions } from './column'
import { isExpression, stripQuotes } from './names'
import type { Actions, Column, Group, Index, ParseResult, Project, Ref, RelationOp, SchemaError, StickyNote, Table } from './model'

export { parseColumn } from './column'

const NAME = '(?:"[^"]+"|[^\\s.<>()"]+)'
const COMPOSITE = new RegExp(`^\\(([^)]+)\\)\\s*(<>|>|<|-)\\s*((?:${NAME}\\.)?${NAME})\\.\\(([^)]+)\\)$`)
const RESERVED = ['_include', '_types', '_partials', '_groups', '_project', '_notes']
const PROJECT_KEYS = ['name', 'database', 'note']
const COLOR = /^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|[a-z]+)$/

// the yaml tree is loosely typed; only keys, values and ranges matter here
type AnyPair = Pair<any, any>

/** A relation waiting until all tables are known. */
interface PendingRef extends Actions {
  op: RelationOp
  node: Node
  from: { table: string; columns: string[] }
  to: { table: string; columns: string[] }
}

const keyOf = (pair: AnyPair): string => String(pair.key?.value ?? pair.key)
const isEmpty = (node: unknown) => node == null || (isScalar(node) && node.value == null)
const textOf = (node: unknown): string | null => (isScalar(node) && node.value != null ? String(node.value) : null)
const listOf = (node: unknown) => (isSeq(node) ? node.items.map(textOf) : null)

/** A top-level entry and the document it came from, which resolves its aliases. */
export interface Entry {
  pair: AnyPair
  doc: Document.Parsed
}

/** fatal means invalid YAML. */
export function parseSchema(text: string): ParseResult {
  const lines = new LineCounter()
  const doc = parseDocument(text, { lineCounter: lines, prettyErrors: false })
  const errors: SchemaError[] = []
  const at: ReportError = (node, message) => {
    const [from, to] = (node as ParsedNode | null | undefined)?.range ?? [0, 0]
    errors.push({ from, to: Math.max(to, from), line: lines.linePos(from).line, message })
  }
  const broken = (): ParseResult => ({ tables: [], refs: [], groups: [], notes: [], errors, fatal: true })
  if (doc.errors.length) {
    for (const e of doc.errors) at({ range: e.pos }, msg('parse.yaml', { message: e.message }))
    return broken()
  }
  const root = doc.contents as YAMLMap<any, any> | null
  if (root && !isMap(root)) {
    at(root, msg('parse.tableLayout'))
    return broken()
  }
  const pairs: AnyPair[] = root?.items ?? []
  // one text has no files to read; parseFiles in include.ts does
  const include = pairs.find((p) => keyOf(p) === '_include')
  if (include) at(include.key, msg('parse.include'))
  return buildSchema(pairs.map((pair) => ({ pair, doc })), errors, at)
}

/** Builds the model from top-level entries; problems are added to errors. */
export function buildSchema(entryList: Entry[], errors: SchemaError[], at: ReportError): ParseResult {
  const pairs = entryList.map((e) => e.pair)
  const docs = new Map(entryList.map((e) => [e.pair.value, e.doc]))
  const section = (name: string) => pairs.find((p) => keyOf(p) === name)?.value
  const entries = (name: string, hint: Message): AnyPair[] => {
    const node = section(name)
    if (isEmpty(node)) return []
    if (isMap(node)) return node.items
    at(node, hint)
    return []
  }

  const types = parseTypes(section('_types'), at)
  for (const def of types.values()) {
    const error = def.alias && applyType({ type: def.name, def: null }, types)
    if (error) at(def.node, error)
  }
  const partials = new Map(entries('_partials', msg('parse.partials')).map((p) => [keyOf(p), p.value]))

  const tables: Table[] = []
  const pending: PendingRef[] = []

  function readColumn(table: Table, name: string, node: any): Column {
    let spec = node
    const extra: { note?: string; check?: string; default?: string } = {}
    if (isMap(node)) {
      spec = null
      for (const pair of node.items) {
        const key = keyOf(pair)
        if (key === 'type') spec = pair.value
        else if (['note', 'check', 'default'].includes(key)) {
          const value = textOf(pair.value)
          if (value == null) at(pair.value ?? pair.key, msg('parse.needsValue', { key, column: name }))
          else extra[key as keyof typeof extra] = value
        } else at(pair.key, msg('parse.unknownProperty', { column: name, key }))
      }
    }
    if (!isScalar(spec) || typeof spec.value !== 'string') {
      at(spec ?? node, msg('parse.needsType', { column: name }))
      return { name, ...parseColumn('?'), type: '' }
    }
    const col: Column = { name, ...parseColumn(spec.value) }
    if (extra.default != null) col.def = extra.default
    if (extra.note) col.note = extra.note
    if (extra.check) col.check = extra.check
    if (col.orphanActions) at(spec, msg('parse.actionsNeedRef', { column: name }))
    if (col.unknown.length) at(spec, msg('parse.unknownWords', { words: col.unknown.join(' '), column: name }))
    const problem = applyType(col, types)
    if (problem) at(spec, problem)
    for (const { op, table: target, column, onDelete, onUpdate } of col.refs)
      pending.push({ op, onDelete, onUpdate, node: spec, from: { table: table.name, columns: [name] }, to: { table: target, columns: [column] } })
    return col
  }

  function readIndexes(table: Table, node: any) {
    if (!isSeq(node)) return at(node, msg('parse.indexesList'))
    for (const item of node.items) {
      // a null column is a non-string item, reported below
      let index: { columns: (string | null)[]; unique: boolean; name?: string; type?: string; where?: string } | null = null
      if (isSeq(item)) index = { columns: listOf(item)!, unique: false }
      else if (isScalar(item) && item.value != null) index = { columns: [String(item.value)], unique: false }
      else if (isMap(item)) {
        const get = (k: string): any => item.items.find((p) => keyOf(p as AnyPair) === k)?.value
        const short = get('unique')
        const columns = get('columns') ?? (isScalar(short) && typeof short.value === 'boolean' ? null : short)
        const list = isSeq(columns) ? listOf(columns) : textOf(columns) && [textOf(columns)]
        const unknown = (item.items as AnyPair[]).map(keyOf).filter((k) => !['columns', 'unique', 'name', 'type', 'where'].includes(k))
        if (list && !unknown.length)
          index = { columns: list, unique: !!short && short.value !== false, name: textOf(get('name')) ?? undefined, type: textOf(get('type'))?.toLowerCase(), where: textOf(get('where'))?.trim() || undefined }
      }
      if (!index?.columns.length || index.columns.includes(null))
        at(item, msg('parse.indexShape'))
      else table.indexes.push({ ...index, node: item } as Index)
    }
  }

  function readRefs(table: Table, node: any) {
    if (!isSeq(node)) return at(node, msg('parse.refsList'))
    for (const item of node.items) {
      const { rest, actions } = takeActions(textOf(item) ?? '')
      const m = COMPOSITE.exec(rest.trim())
      const split = (s: string) => s.split(',').map((c) => stripQuotes(c.trim())).filter(Boolean)
      if (!m || split(m[1]).length !== split(m[4]).length) at(item, msg('parse.refShape'))
      else pending.push({ op: m[2] as RelationOp, ...actions, node: item as Node, from: { table: table.name, columns: split(m[1]) }, to: { table: stripQuotes(m[3]), columns: split(m[4]) } })
    }
  }

  const aliases = new Map<string, string>()

  function readAlias(table: Table, node: any) {
    const alias = textOf(node)
    if (!alias || aliases.has(alias) || pairs.some((p) => keyOf(p) === alias)) return at(node, msg('parse.alias', { alias: String(alias) }))
    aliases.set(alias, table.name)
    table.alias = alias
  }

  const rows: { table: Table; node: any; doc: Document.Parsed }[] = []

  function readRecords({ table, node, doc }: { table: Table; node: any; doc: Document.Parsed }) {
    if (!isSeq(node)) return at(node, msg('parse.recordsList'))
    for (const item of node.items as any[]) {
      if (!isMap(item)) {
        at(item, msg('parse.recordsList'))
        continue
      }
      const unknown = (item.items as AnyPair[]).find((p) => !table.columns.some((c) => c.name === keyOf(p)))
      if (unknown) at(unknown.key, msg('parse.noColumn', { table: table.name, column: keyOf(unknown) }))
      else (table.records ??= []).push(item.toJS(doc) as Record<string, unknown>)
    }
  }

  for (const pair of pairs) {
    const { value } = pair
    if (RESERVED.includes(keyOf(pair))) continue
    const table: Table = { name: keyOf(pair), columns: [], indexes: [], checks: [], note: '', color: '' }
    tables.push(table)
    if (isEmpty(value)) continue
    if (!isMap(value)) {
      at(value, msg('parse.columnShape', { table: table.name }))
      continue
    }
    const items = value.items as AnyPair[]
    const local = new Set(items.map(keyOf))
    const columns = new Map<string, Column>() // keeps declaration order; own columns override partial ones
    for (const item of items) {
      const name = keyOf(item)
      const node: any = item.value
      if (name === '_note') table.note = String(node?.value ?? '')
      else if (name === '_color') {
        const color = String(node?.value ?? '')
        if (COLOR.test(color)) table.color = color
        else at(node ?? item.key, msg('parse.color'))
      } else if (name === '_alias') readAlias(table, node)
      else if (name === '_records') rows.push({ table, node, doc: docs.get(value)! })
      else if (name === '_indexes') readIndexes(table, node)
      else if (name === '_refs') readRefs(table, node)
      else if (name === '_checks') {
        const checks = listOf(node)
        if (!checks || checks.includes(null)) at(node ?? item.key, msg('parse.checksList'))
        else table.checks.push(...(checks as string[]))
      } else if (name === '_use') {
        for (const use of isSeq(node) ? node.items : [node]) {
          const partial = partials.get(textOf(use) as string)
          if (!isMap(partial)) at(use ?? item.key, msg('parse.noPartial', { name: String(textOf(use)) }))
          else
            for (const p of partial.items as AnyPair[])
              if (!local.has(keyOf(p))) columns.set(keyOf(p), readColumn(table, keyOf(p), p.value))
        }
      } else columns.set(name, readColumn(table, name, node))
    }
    table.columns = [...columns.values()]
    // readIndexes keeps the node so errors point at it
    for (const index of table.indexes as (Index & { node?: Node })[]) {
      for (const c of index.columns)
        if (!isExpression(c) && !columns.has(c)) at(index.node, msg('parse.indexColumn', { column: `${table.name}.${c}` }))
      delete index.node
    }
  }

  rows.forEach(readRecords)

  const tableNamed = (name: string) => tables.find((t) => t.name === name) ?? tables.find((t) => t.name === aliases.get(name))

  const refs: Ref[] = []
  for (const { op, onDelete, onUpdate, node, from, to: written } of pending) {
    const source = tableNamed(from.table)
    const target = tableNamed(written.table)
    const to = { ...written, table: target?.name ?? written.table }
    if (!target) {
      at(node, msg('parse.noTable', { table: to.table }))
      continue
    }
    const find = (t: Table, c: string) => t.columns.find((col) => col.name === c)
    const missing = ([[source, from], [target, to]] as [Table, PendingRef['from']][]).flatMap(([t, end]) => end.columns.filter((c) => !find(t, c)).map((c) => msg('parse.noColumn', { table: t.name, column: c })))
    if (missing.length) {
      at(node, missing[0])
      continue
    }
    // the side holding the foreign key
    const [child, childEnd] = (op === '<' ? [target, to] : [source, from]) as [Table, PendingRef['from']]
    if (op !== '<>') for (const c of childEnd.columns) find(child, c)!.fk = true
    if ([onDelete, onUpdate].includes('set null') && childEnd.columns.some((c) => !find(child, c)!.nullable))
      at(node, msg('parse.setNull'))
    const end = (e: PendingRef['from']) => ({ ...e, column: e.columns[0] })
    refs.push({ id: `${from.table}(${from.columns})${op}${to.table}(${to.columns})`, op, onDelete, onUpdate, from: end(from), to: end(to) })
  }

  const groups: Group[] = []
  const grouped = new Set<string>()
  for (const pair of entries('_groups', msg('parse.groupsShape'))) {
    const name = keyOf(pair)
    let list = pair.value
    const group: Group = { name, tables: [], color: '', note: '' }
    if (isMap(list)) {
      const get = (k: string): any => (pair.value.items as AnyPair[]).find((p) => keyOf(p) === k)?.value
      list = get('tables')
      group.note = textOf(get('note')) ?? ''
      const color = textOf(get('color')) ?? ''
      if (color && !COLOR.test(color)) at(get('color'), msg('parse.groupColor'))
      else group.color = color
    }
    if (!isSeq(list)) {
      at(pair.value ?? pair.key, msg('parse.groupTables', { name }))
      continue
    }
    for (const item of list.items) {
      const written = textOf(item)!
      const table = tableNamed(written)?.name
      if (!table) at(item, msg('parse.noTable', { table: written }))
      else if (grouped.has(table)) at(item, msg('parse.grouped', { table }))
      else {
        grouped.add(table)
        group.tables.push(table)
      }
    }
    if (group.tables.length) groups.push(group)
  }

  const notes: StickyNote[] = []
  for (const pair of entries('_notes', msg('parse.notesShape'))) {
    const text = textOf(pair.value)
    if (text == null) at(pair.value ?? pair.key, msg('parse.notesShape'))
    else notes.push({ name: keyOf(pair), text: text.replace(/\n+$/, '') })
  }

  let project: Project | undefined
  const settings = entries('_project', msg('parse.projectShape'))
  if (settings.length) {
    project = { name: '', database: '', note: '' }
    for (const pair of settings) {
      const key = keyOf(pair)
      const value = textOf(pair.value)
      if (!PROJECT_KEYS.includes(key) || value == null) at(pair.key, msg('parse.projectShape'))
      else project[key as keyof Project] = value.replace(/\n+$/, '')
    }
  }

  return { tables, refs, groups, notes, ...(project && { project }), errors, fatal: false }
}
