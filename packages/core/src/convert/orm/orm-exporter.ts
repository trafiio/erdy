import { createWarnings, translate, type Locale, type Warn } from '../../i18n'
import { splitName } from '../../schema/names'
import type { ReferentialAction, Schema } from '../../schema/model'
import { Exporter, type ExportResult } from '../converter'
import { isKey, lower, namer, reachedTwice, type LoweredTable } from '../relational'
import { isLob, splitType, VENDOR_TYPES, type ForeignKey, type SqlColumn } from '../sql/sql-types'

export interface Column extends SqlColumn {
  /** base type name, arguments and [] of the column */
  kind: string
  args?: string
  array: boolean
}

export interface Table extends Omit<LoweredTable, 'columns'> {
  space: string | null
  short: string
  columns: Column[]
}

/** A foreign key with the field names both sides get in the generated code. */
export interface Relation {
  child: Table
  parent: Table
  columns: string[]
  references: string[]
  one: boolean
  optional: boolean
  onDelete: ReferentialAction
  onUpdate: ReferentialAction
  /** constraint and relation name */
  name: string
  /** field on the child, then on the parent */
  field: string
  back: string
}

export interface Model {
  tables: Table[]
  relations: Relation[]
  /** constraint and index names, as the SQL export writes them */
  name: (...parts: string[]) => string
}

export const identifier = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9_]+/g, '_') || 'x'

/** Returns names that are unique among those already handed out. */
export function uniqueNames(taken: Iterable<string> = []) {
  const used = new Set([...taken].map((n) => n.toLowerCase()))
  return (wanted: string) => {
    let name = wanted
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${wanted}_${i}`
    used.add(name.toLowerCase())
    return name
  }
}

/** Code generators for an ORM; a subclass per ORM, then one per database. */
export abstract class OrmExporter extends Exporter {
  protected abstract readonly database: string
  protected abstract readonly filename: string
  /** cascade paths and cycles are rejected */
  protected readonly singleCascadePath: boolean = false
  protected readonly unsupportedActions: readonly ReferentialAction[] = []

  protected abstract write(model: Model, schema: Schema, warn: Warn): string

  /** Whether this database can use the column in a key. */
  protected lobKeys(): boolean {
    return false
  }

  /** Why the database cannot index this column; false when it can. */
  protected unindexable(column: Column): boolean {
    return !this.lobKeys() && (isLob(column.kind.toUpperCase()) || column.kind === 'blob' || column.kind === 'json')
  }

  export(schema: Schema, locale: Locale): ExportResult {
    const warnings = createWarnings(locale)
    const model = this.model(schema, warnings.warn)
    const body = this.write(model, schema, warnings.warn)
    const { name = '', note = '' } = schema.project ?? {}
    const about = [this.label, name, ...note.split('\n'), ...warnings.list().map((w) => translate(locale, 'note.prefix', { text: w }))]
    const header = about.filter(Boolean).map((line) => `// ${line}`).join('\n')
    return { text: `${header}\n\n${body}\n`, warnings: warnings.list(), filename: this.filename }
  }

  private model(schema: Schema, warn: Warn): Model {
    const name = namer(60)
    const { tables: lowered, fks } = lower(schema, warn)
    const tables = new Map<string, Table>()
    for (const t of lowered.values()) {
      if (!t.columns.length) {
        warn('export.emptyTable', { table: t.name })
        continue
      }
      const [space, short] = splitName(t.name)
      const keys = new Set([...t.pk, ...t.uniques.flatMap((u) => u.columns)])
      const columns = t.columns.map((c): Column => {
        const split = splitType(c.base ?? c.type ?? 'string')
        const { array } = split
        let { args } = split
        let kind = c.type ? split.base : 'string'
        if (!c.type) warn('export.noType', { where: `${t.name}.${c.name}` })
        if (Object.hasOwn(VENDOR_TYPES, kind)) {
          const near = VENDOR_TYPES[kind as keyof typeof VENDOR_TYPES]
          warn('export.ormType', { where: `${t.name}.${c.name}`, type: kind, near })
          args = near === 'decimal' ? '20,0' : undefined
          kind = near
        }
        // a long text or binary type cannot be a key outside PostgreSQL
        if (keys.has(c.name) && !this.lobKeys() && (isLob(kind.toUpperCase()) || kind === 'blob')) {
          warn('export.ormLobKey', { where: `${t.name}.${c.name}`, type: c.type, database: this.database })
          kind = 'string'
        }
        return { ...c, kind, args, array }
      })
      tables.set(t.name, { ...t, space, short, columns })
    }
    return { tables: [...tables.values()], relations: this.relations(tables, fks, name, warn), name }
  }

  private relations(tables: Map<string, Table>, fks: ForeignKey[], name: Model['name'], warn: Warn): Relation[] {
    const fields = new Map([...tables.values()].map((t) => [t.name, uniqueNames(t.columns.map((c) => identifier(c.name)))]))
    const cascading: ForeignKey[] = []
    return fks.flatMap((fk): Relation[] => {
      const child = tables.get(fk.child.table)
      const parent = tables.get(fk.parent.table)
      const where = `${fk.child.table}(${fk.child.columns.join(', ')})`
      if (!child || !parent) return []
      if (!isKey(parent, fk.parent.columns)) {
        warn('export.fkNotKey', { where, target: `${parent.name}(${fk.parent.columns.join(', ')})` })
        return []
      }
      let { onDelete = 'no action', onUpdate = 'no action' } = fk.ref
      const columns = fk.child.columns.map((c) => child.columns.find((x) => x.name === c)!)
      const optional = columns.some((c) => c.nullable && !child.pk.includes(c.name))
      const allowed = (event: 'DELETE' | 'UPDATE', action: ReferentialAction): ReferentialAction => {
        if (!this.unsupportedActions.includes(action) && !(action === 'set null' && !optional)) return action
        warn('export.ormAction', { where, action: `ON ${event} ${action.toUpperCase()}` })
        return 'no action'
      }
      onDelete = allowed('DELETE', onDelete)
      onUpdate = allowed('UPDATE', onUpdate)
      if (this.singleCascadePath) {
        const next = { ...fk, ref: { ...fk.ref, onDelete, onUpdate } }
        if (reachedTwice([...cascading, next])) {
          warn('export.mssqlCascade', { where })
          onDelete = onUpdate = 'no action'
        } else cascading.push(next)
      }
      const single = fk.child.columns.length === 1 ? identifier(fk.child.columns[0]) : ''
      const target = identifier(parent.short)
      // several keys to one table are told apart by their columns
      const repeated = fks.filter((other) => other.child.table === child.name && other.parent.table === parent.name).length > 1
      const one = isKey(child, fk.child.columns) as boolean
      return [{
        child, parent, columns: fk.child.columns, references: fk.parent.columns, one, optional, onDelete, onUpdate,
        name: name('fk', ...[child.space, child.short].filter((p) => p !== null), ...fk.child.columns),
        field: fields.get(child.name)!(/_id$/i.test(single) ? single.slice(0, -3) : repeated && single ? `${single}_${target}` : target),
        back: fields.get(parent.name)!(repeated ? `${identifier(child.short)}_${fk.child.columns.map(identifier).join('_')}` : identifier(child.short)),
      }]
    })
  }
}
