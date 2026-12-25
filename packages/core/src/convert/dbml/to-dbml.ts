import { isSerial, plainInteger } from '../sql/sql-types'
import type { Warn } from '../../messages'
import { isExpression, splitName, unquote } from '../../schema/names'
import type { Column, Schema, Table } from '../../schema/model'

const id = (s: string) => (/^[A-Za-z_]\w*$/.test(s) ? s : `"${String(s).replaceAll('"', '\\"')}"`)
const tableId = (name: string) => splitName(name).filter(Boolean).map((part) => id(part!)).join('.')
const str = (s: string) => {
  const text = String(s).replaceAll('\\', '\\\\').replaceAll("'", "\\'")
  return text.includes('\n') ? `'''${text}'''` : `'${text}'`
}
const hex = (c: string | undefined) => /^#([0-9a-fA-F]{3}){1,2}$/.test(c ?? '')
const part = (s: string) => (isExpression(s) ? `\`${s}\`` : id(s))
const columnsId = (cols: string[]) => (cols.length > 1 ? `(${cols.map(part).join(', ')})` : part(cols[0]))

function dbmlValue(value: unknown): string {
  if (value == null) return 'null'
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'object') return str(JSON.stringify(value))
  const text = String(value)
  return /^(now\(\)|current_timestamp(\(\))?)$/i.test(text) ? `\`${text}\`` : str(text)
}

function dbmlRecords(t: Table): string | null {
  const columns = t.columns.map((c) => c.name).filter((name) => t.records?.some((row) => Object.hasOwn(row, name)))
  if (!columns.length) return null
  const rows = t.records!.map((row) => `  ${columns.map((name) => dbmlValue(row[name])).join(', ')}`)
  return `records ${tableId(t.name)}(${columns.map(id).join(', ')}) {\n${rows.join('\n')}\n}`
}

function dbmlDefault(c: Column) {
  const value = c.def!
  if (/^(true|false|null|-?\d+(\.\d+)?)$/i.test(value)) return value
  if (c.enum || /^'(?:[^']|'')*'$/.test(value) || /^".*"$/.test(value)) return str(unquote(value))
  return `\`${value}\``
}

export function toDbml(schema: Schema, warn: Warn = () => {}): string {
  const enums = new Map<string, string[]>()
  const tables = schema.tables.map((t) => {
    const pk = t.columns.filter((c) => c.pk)
    const lines = t.columns.map((c) => {
      let type = (c.base ?? c.type) || 'varchar'
      const serial = isSerial(type)
      if (serial) type = plainInteger(type)
      if (c.enum) {
        enums.set(c.enum.name, c.enum.values)
        type = c.enum.name + (type.endsWith('[]') ? '[]' : '')
      }
      type = type.replace(/\s*,\s*/g, ',')
      if (!/^[\w.]+(\([\w,]+\))?(\[\])?$/.test(type)) type = `"${type}"`
      const settings = [
        c.pk && pk.length === 1 && 'pk',
        serial && 'increment',
        !c.nullable && !(c.pk && pk.length === 1) && 'not null',
        c.unique && !c.pk && 'unique',
        c.def != null && `default: ${dbmlDefault(c)}`,
        c.check && `check: \`${c.check}\``,
        c.note && `note: ${str(c.note)}`,
      ].filter(Boolean)
      return `  ${id(c.name)} ${type}${settings.length ? ` [${settings.join(', ')}]` : ''}`
    })
    if (!t.columns.length) return null // DBML rejects empty tables
    const indexes = [
      ...(pk.length > 1 ? [`    (${pk.map((c) => id(c.name)).join(', ')}) [pk]`] : []),
      ...t.indexes.flatMap((i) => {
        if (i.where) {
          warn(i.unique ? 'export.partialUnique' : 'export.partialIndex', { table: t.name, database: 'DBML' })
          if (i.unique) return []
        }
        const settings = [i.unique && 'unique', i.type && `type: ${i.type}`, i.name && `name: ${str(i.name)}`].filter(Boolean)
        return `    ${columnsId(i.columns)}${settings.length ? ` [${settings.join(', ')}]` : ''}`
      }),
    ]
    if (indexes.length) lines.push('', '  indexes {', ...indexes, '  }')
    if (t.checks.length) lines.push('', '  checks {', ...t.checks.map((c) => `    \`${c}\``), '  }')
    if (t.note) lines.push('', `  Note: ${str(t.note)}`)
    return `Table ${tableId(t.name)}${t.alias ? ` as ${id(t.alias)}` : ''}${hex(t.color) ? ` [headercolor: ${t.color}]` : ''} {\n${lines.join('\n')}\n}`
  }).filter(Boolean)

  const enumBlocks = [...enums].map(([name, values]) => `Enum ${id(name)} {\n${values.map((v) => `  ${id(v)}`).join('\n')}\n}`)
  const refs = schema.refs.map((r) => {
    const settings = [r.onDelete && `delete: ${r.onDelete}`, r.onUpdate && `update: ${r.onUpdate}`].filter(Boolean)
    return `Ref: ${tableId(r.from.table)}.${columnsId(r.from.columns)} ${r.op} ${tableId(r.to.table)}.${columnsId(r.to.columns)}${settings.length ? ` [${settings.join(', ')}]` : ''}`
  })
  const groups = schema.groups.map((g) => {
    const settings = [hex(g.color) && `color: ${g.color}`, g.note && `note: ${str(g.note)}`].filter(Boolean)
    return `TableGroup ${id(g.name)}${settings.length ? ` [${settings.join(', ')}]` : ''} {\n${g.tables.map((t) => `  ${tableId(t)}`).join('\n')}\n}`
  })
  const { project } = schema
  const settings = project && [project.database && `  database_type: ${str(project.database)}`, project.note && `  Note: ${str(project.note)}`].filter(Boolean)
  const about = project && `Project ${id(project.name || 'project')} {\n${settings!.join('\n')}\n}`
  const notes = schema.notes.map((n) => `Note ${id(n.name)} {\n  ${str(n.text)}\n}`)
  const records = schema.tables.map(dbmlRecords).filter(Boolean)
  // DBML rejects a relation declared twice
  return [about, ...enumBlocks, ...tables, [...new Set(refs)].join('\n'), ...groups, ...notes, ...records].filter(Boolean).join('\n\n') + '\n'
}
