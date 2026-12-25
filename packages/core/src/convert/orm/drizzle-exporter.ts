import type { Warn } from '../../messages'
import { quoteColumns } from '../expression'
import { isExpression, unquote } from '../../schema/names'
import type { Schema } from '../../schema/model'
import { isConstraint, specialType } from '../relational'
import type { CommonType } from '../sql/sql-types'
import { identifier, OrmExporter, uniqueNames, type Column, type Model, type Relation, type Table } from './orm-exporter'

/** A column builder of the dialect and its options object. */
export interface DrizzleType {
  fn: string
  options?: string
  /** .default() takes a plain value of this kind */
  value?: 'number' | 'string' | 'boolean'
  /** appended calls, such as .autoincrement() */
  chain?: string
  /** SQL type for a type the dialect has no builder for */
  custom?: string
}

/** JavaScript words and the helpers a table variable must not shadow. */
const RESERVED = ('break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield '
  + 'let static await implements interface package private protected public arguments eval undefined table sql one many relations').split(' ')

const text = (value: string) => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n').replaceAll('\r', '\\r')}'`
const raw = (value: string) => `sql\`${value.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${')}\``
const isName = (name: string) => /^[A-Za-z_$][\w$]*$/.test(name)
const key = (name: string) => (isName(name) ? name : text(name))
const member = (object: string, name: string) => (isName(name) ? `${object}.${name}` : `${object}[${text(name)}]`)
const doc = (note: string | undefined, indent: string) => (note ? `${indent}/** ${note.replaceAll('*/', '* /').replace(/\n/g, `\n${indent} * `)} */\n` : '')
const moduleLine = (names: string[], path: string) => ['import {', names.join(', '), '} from', text(path)].join(' ')
const variable = (name: string) => identifier(name).replace(/^(?=\d)/, '_')

/** Whether foreign keys lead from the table through others back to it. */
function inCircle(table: Table, relations: Relation[]) {
  const seen = new Set<Table>()
  const stack = [table]
  while (stack.length) {
    const from = stack.pop()!
    for (const { child, parent } of relations) {
      if (child !== from || parent === from) continue
      if (parent === table) return true
      if (!seen.has(parent)) {
        seen.add(parent)
        stack.push(parent)
      }
    }
  }
  return false
}

/** A Drizzle ORM schema module (drizzle-orm 0.4x). */
export abstract class DrizzleExporter extends OrmExporter {
  protected readonly partialIndexes: boolean = false

  /** A column name inside SQL kept as written. */
  protected quoteColumn(name: string) {
    return `"${name.replaceAll('"', '""')}"`
  }
  abstract readonly id: string
  protected readonly filename = 'schema.ts'
  protected abstract readonly module: string
  protected abstract readonly tableFn: string
  protected abstract readonly schemaFn: string
  /** type of an entry of the table's extra config */
  protected abstract readonly extraType: string
  protected abstract readonly types: Record<CommonType, DrizzleType>
  protected readonly lists: boolean = false
  protected abstract readonly uuidDefault: string
  protected abstract readonly nowDefault: string

  get label() {
    return `Drizzle (${this.database})`
  }

  /** The builder call for an enum column; declarations go into `head`. */
  protected abstract enumColumn(column: Column, table: Table, imports: Set<string>, declare: (name: string, code: (id: string) => string) => string): string

  protected abstract indexLine(label: string, on: string, type: string | undefined, table: Table, warn: Warn): string

  private builder(column: Column, where: string, imports: Set<string>, customs: Map<string, string>, warn: Warn): [string, DrizzleType] {
    const found = this.types[column.kind as CommonType]
    if (!found) warn('export.unknownType', { where, type: column.type })
    const type: DrizzleType = found ?? { fn: '', custom: column.type, value: 'string' }
    if (type.custom) {
      imports.add('customType')
      const id = variable(`${type.custom}_type`)
      customs.set(id, `const ${id} = customType<{ data: ${type.fn === 'bytes' ? 'Buffer' : 'string'} }>({ dataType: () => ${text(type.custom)} })`)
      return [`${id}(${text(column.name)})`, type]
    }
    imports.add(type.fn)
    let options = type.options
    if (column.args && ['varchar', 'char', 'string'].includes(column.kind) && /^\d+$/.test(column.args)) options = `length: ${column.args}`
    if (column.args && column.kind === 'decimal') {
      const [precision, scale] = column.args.split(',').map((part) => part.trim())
      options = [`precision: ${precision}`, scale && `scale: ${scale}`].filter(Boolean).join(', ')
    }
    return [`${type.fn}(${text(column.name)}${options ? `, { ${options} }` : ''})${type.chain ?? ''}`, type]
  }

  private defaultValue(column: Column, type: DrizzleType, list: boolean, imports: Set<string>): string {
    const value = column.def!
    const low = value.toLowerCase()
    const expression = (code: string) => (imports.add('sql'), raw(code))
    if (/^(now\(\)|current_timestamp(\(\))?)$/.test(low)) return expression(this.nowDefault)
    if (/^(uuid\(\)|gen_random_uuid\(\)|newid\(\))$/.test(low)) return expression(this.uuidDefault)
    if (column.enum && !list) return text(unquote(value))
    if (!list) {
      if (type.value === 'boolean' && (low === 'true' || low === 'false')) return low
      if (type.value === 'number' && /^-?\d+(\.\d+)?$/.test(value)) return value
      if (type.value === 'string' && /^['"]/.test(value)) return text(unquote(value))
    }
    return expression(/^".*"$/.test(value) ? `'${unquote(value).replaceAll("'", "''")}'` : value)
  }

  protected write({ tables, relations, name }: Model, _schema: Schema, warn: Warn): string {
    const imports = new Set<string>([this.tableFn])
    const customs = new Map<string, string>()
    const head = new Map<string, string>()
    const builders = Object.values(this.types).map((t) => t.fn)
    const global = uniqueNames([...RESERVED, ...builders, this.tableFn, this.schemaFn, 'pgEnum', 'mysqlEnum', 'customType', 'primaryKey', 'foreignKey', 'unique', 'uniqueIndex', 'index', 'check'])
    const declared = new Map<string, string>()
    const declare = (id: string, code: (id: string) => string) => {
      let found = declared.get(id)
      if (!found) {
        found = global(variable(id))
        declared.set(id, found)
        head.set(id, code(found))
      }
      return found
    }
    const spaceOf = (space: string) => declare(`${space}_schema`, (id) => (imports.add(this.schemaFn), `export const ${id} = ${this.schemaFn}(${text(space)})`))
    const vars = new Map(tables.map((t) => [t.name, global(variable(t.space ? `${t.space}_${t.short}` : t.short))]))
    const column = (table: Table, c: string) => member(vars.get(table.name)!, c)

    const blocks = tables.map((t) => {
      const own = (c: string) => member('table', c)
      const sqlText = (code: string) => quoteColumns(code, [...t.columns, t], (n) => this.quoteColumn(n))
      const lines = t.columns.map((c) => {
        const where = `${t.name}.${c.name}`
        const list = c.array && this.lists
        let [code, type]: [string, DrizzleType] = c.enum && (!c.array || list)
          ? [this.enumColumn(c, t, imports, declare), { fn: '', value: 'string' }]
          : this.builder(c, where, imports, customs, warn)
        if (c.array && !this.lists) {
          warn('export.noArray', { where, database: this.database })
          ;[code, type] = this.builder({ ...c, kind: 'json', args: undefined }, where, imports, customs, warn)
        }
        if (list) code += '.array()'
        if (!c.nullable || t.pk.includes(c.name)) code += '.notNull()'
        if (t.pk.length === 1 && t.pk[0] === c.name) code += '.primaryKey()'
        if (c.def != null && !/^null$/i.test(c.def) && !/^(big)?serial(_unsigned)?$/.test(c.kind)) code += `.default(${this.defaultValue(c, type, list, imports)})`
        return `${doc(c.note, '  ')}  ${key(c.name)}: ${code},`
      })

      const extra: string[] = []
      const use = (fn: string) => (imports.add(fn), fn)
      if (t.pk.length > 1) extra.push(`${use('primaryKey')}({ columns: [${t.pk.map(own).join(', ')}] })`)
      const done = [t.pk.join('\n')]
      for (const u of t.uniques) {
        if (done.includes(u.columns.join('\n'))) continue
        done.push(u.columns.join('\n'))
        extra.push(`${use('unique')}(${text(u.name ?? name('uq', t.short, ...u.columns))}).on(${u.columns.map(own).join(', ')})`)
      }
      for (const index of t.indexes) {
        if (isConstraint(index) || index.columns.some((c) => !isExpression(c) && !t.columns.some((x) => x.name === c))) continue
        const long = !specialType(index) && t.columns.find((c) => index.columns.includes(c.name) && this.unindexable(c))
        if (long) {
          warn('export.noIndex', { where: `${t.name}.${long.name}`, type: long.kind, database: this.database })
          continue
        }
        const label = text(index.name ?? name(index.unique ? 'uq' : 'idx', t.short, ...index.columns))
        const on = index.columns.map((c) => (isExpression(c) ? (imports.add('sql'), raw(`(${sqlText(c)})`)) : own(c))).join(', ')
        if (index.where && !this.partialIndexes) {
          warn(index.unique ? 'export.partialUnique' : 'export.partialIndex', { table: t.name, database: this.database })
          if (index.unique) continue
        }
        const line = this.indexLine(`${use(index.unique ? 'uniqueIndex' : 'index')}(${label})`, on, specialType(index), t, warn)
        if (index.where && this.partialIndexes) imports.add('sql')
        extra.push(index.where && this.partialIndexes ? `${line}.where(${raw(sqlText(index.where))})` : line)
      }
      const checks = [
        ...t.columns.flatMap((c) => (c.check ? [[name('ck', t.short, c.name), sqlText(c.check)]] : [])),
        ...t.checks.map((code) => [name('ck', t.short), sqlText(code)]),
      ]
      for (const [label, code] of checks) {
        imports.add('sql')
        extra.push(`${use('check')}(${text(label)}, ${raw(code)})`)
      }
      for (const r of relations.filter((r) => r.child === t)) {
        // inside its own definition a table is only reachable through the argument
        const target = (c: string) => (r.parent === t ? own(c) : column(r.parent, c))
        const actions = `${r.onDelete === 'no action' ? '' : `.onDelete(${text(r.onDelete)})`}${r.onUpdate === 'no action' ? '' : `.onUpdate(${text(r.onUpdate)})`}`
        extra.push(`${use('foreignKey')}({ name: ${text(r.name)}, columns: [${r.columns.map(own).join(', ')}], foreignColumns: [${r.references.map(target).join(', ')}] })${actions}`)
      }

      const create = t.space ? `${spaceOf(t.space)}.table` : this.tableFn
      // tables that reference each other in a circle need one written type, or TypeScript cannot infer either
      let annotation = ''
      if (extra.length && inCircle(t, relations)) {
        imports.add(`type ${this.extraType}`)
        annotation = `: ${this.extraType}[]`
      }
      const tail = extra.length ? `, (table)${annotation} => [\n${extra.map((line) => `  ${line},\n`).join('')}]` : ''
      return `${doc(t.note, '')}export const ${vars.get(t.name)} = ${create}(${text(t.short)}, {\n${lines.join('\n')}\n}${tail})`
    })

    const links = tables.flatMap((t) => {
      const fields = [
        ...relations.filter((r) => r.child === t).map((r) =>
          `  ${key(r.field)}: one(${vars.get(r.parent.name)}, { fields: [${r.columns.map((c) => column(t, c)).join(', ')}], references: [${r.references.map((c) => column(r.parent, c)).join(', ')}], relationName: ${text(r.name)} }),`),
        ...relations.filter((r) => r.parent === t).map((r) => {
          const alone = relations.filter((other) => [other.child, other.parent].includes(r.child) && [other.child, other.parent].includes(t)).length === 1
          return r.one && alone && r.child !== t
            ? `  ${key(r.back)}: one(${vars.get(r.child.name)}),`
            : `  ${key(r.back)}: many(${vars.get(r.child.name)}, { relationName: ${text(r.name)} }),`
        }),
      ]
      if (!fields.length) return []
      const used = ['one', 'many'].filter((fn) => fields.some((line) => line.includes(`: ${fn}(`)))
      return [`export const ${global(`${vars.get(t.name)}Relations`)} = relations(${vars.get(t.name)}, ({ ${used.join(', ')} }) => ({\n${fields.join('\n')}\n}))`]
    })
    if (tables.some((t) => t.records.length)) warn('export.ormRecords', { orm: 'Drizzle' })

    const root = [links.length && 'relations', imports.delete('sql') && 'sql'].filter((name) => typeof name === 'string')
    const header = [...(root.length ? [moduleLine(root, 'drizzle-orm')] : []), moduleLine([...imports].sort(), `drizzle-orm/${this.module}`)].join('\n')
    return [header, [...customs.values()].join('\n'), [...head.values()].join('\n'), ...blocks, ...links].filter(Boolean).join('\n\n')
  }
}
