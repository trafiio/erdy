import { Document, visit, isScalar, type Pair } from 'yaml'
import type { Warn } from '../../messages'
import { parseColumn } from '../../schema/column'
import { quoteName, splitName } from '../../schema/names'
import type { ImportColumn, ImportModel, ImportResult } from './model'
import { normalizeType } from './normalize-type'

const clean = (name: string, renamed: 'import.renamedTable' | 'import.renamedColumn', warn: Warn) => {
  const out = name.replace(/\s+/g, ' ').trim().replace(/[.<>(),:"]+/g, '_')
  if (out !== name) warn(renamed, { from: name, to: out })
  return out
}

const SERIAL: Record<string, string> = { int: 'serial', bigint: 'bigserial', int_unsigned: 'serial_unsigned', bigint_unsigned: 'bigserial_unsigned' }

/** Intermediate model to YAML. */
export function writeYaml({ enums, tables, rels, groups = {}, project, notes = {}, warnings }: ImportModel): ImportResult {
  for (const t of tables) {
    const parts = splitName(t.name).filter(Boolean)
    t.label = parts.map((p) => clean(p!, 'import.renamedTable', warnings.warn)).join('.')
    t.refs = []
    for (const c of t.columns.values()) {
      c.label = clean(c.name, 'import.renamedColumn', warnings.warn)
      c.refs = []
    }
  }
  for (const rel of rels) {
    const action = [['delete', rel.onDelete], ['update', rel.onUpdate]]
      .filter(([, a]) => a).map(([k, a]) => ` ${k}:${a!.toLowerCase().replaceAll(' ', '-')}`).join('')
    const own = rel.columns.map((c) => c.label!)
    const theirs = rel.parentColumns.map((c) => c.label!)
    const [column] = rel.columns
    if (own.length === 1 && !column.refs!.length) column.refs!.push(`${rel.op} ${quoteName(rel.parent.label!)}.${quoteName(theirs[0])}${action}`)
    else rel.child.refs!.push(`(${own.map(quoteName).join(', ')}) ${rel.op} ${quoteName(rel.parent.label!)}.(${theirs.map(quoteName).join(', ')})${action}`)
  }

  const root: Record<string, unknown> = {}
  const about = Object.entries(project ?? {}).filter(([, value]) => value)
  if (about.length) root._project = Object.fromEntries(about)
  if (enums.size) root._types = Object.fromEntries(enums)
  for (const t of tables) {
    const body: Record<string, unknown> = {}
    if (t.alias) body._alias = t.alias
    if (t.note) body._note = t.note
    if (t.color) body._color = t.color
    for (const c of t.columns.values()) {
      const { type: normal, lossy } = c.enumType ? { type: c.enumType, lossy: false } : normalizeType(c.type || 'string')
      let type = normal
      if (c.increment) {
        const serial = SERIAL[type]
        if (serial) type = serial
        else if (!/serial/.test(type)) warnings.warn('import.lostIncrement', { column: `${t.name}.${c.name}`, type })
      }
      if (lossy) warnings.warn('import.typeRewritten', { from: c.type, to: type })
      const checks = c.checks ?? []
      body[c.label!] = columnValue({ ...c, type, check: checks.length > 1 ? checks.map((x) => `(${x})`).join(' AND ') : checks[0] })
    }
    const label = (n: string) => t.columns.get(n.toLowerCase())?.label ?? n
    if (t.indexes.length)
      body._indexes = t.indexes.map(({ columns, unique, name, type, where }) => {
        const list = columns.map(label)
        if (name || type || where) return { columns: list, ...(unique && { unique: true }), ...(type && { type }), ...(name && { name }), ...(where && { where }) }
        return unique ? { unique: list } : list
      })
    if (t.refs!.length) body._refs = t.refs
    if (t.checks.length) body._checks = t.checks
    if (t.records?.length)
      body._records = t.records.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [label(key), value])))
    root[t.label!] = body
  }
  if (Object.keys(groups).length) root._groups = groups
  if (Object.keys(notes).length) root._notes = notes
  return { yaml: stringify(root), warnings: warnings.list() }
}

/** One line when it reads back the same, else the long form. */
function columnValue(c: ImportColumn & { check?: string }) {
  const head = [c.type + (c.nullable ? '?' : ''), c.pk && 'pk', c.unique && !c.pk && 'unique', ...c.refs!].filter(Boolean).join(' ')
  const full = c.def == null ? head : `${head} = ${c.def}`
  const short = c.def == null || parseColumn(full).def === c.def
  if (short && !c.note && !c.check) return full
  return { type: short ? full : head, ...(!short && { default: c.def }), ...(c.note && { note: c.note }), ...(c.check && { check: c.check }) }
}

function stringify(root: Record<string, unknown>) {
  if (!Object.keys(root).length) return ''
  const doc = new Document(root)
  // short name lists on one line: [a, b]
  visit(doc, {
    Seq(_, node, path) {
      const key = (path.findLast((p) => (p as Pair).key) as Pair<{ value?: unknown }> | undefined)?.key?.value
      if (key !== '_refs' && key !== '_checks' && node.items.every(isScalar)) node.flow = true
    },
    // one sample row per line
    Map(_, node, path) {
      const key = (path.findLast((p) => (p as Pair).key) as Pair<{ value?: unknown }> | undefined)?.key?.value
      if (key === '_records') node.flow = true
    },
  })
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false }).replace(/\n(?=\S)/g, '\n\n')
}
