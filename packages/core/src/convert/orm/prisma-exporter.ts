import type { MessageKey, Warn } from '../../i18n'
import { isExpression, unquote } from '../../schema/names'
import type { Schema } from '../../schema/model'
import { isConstraint, specialType } from '../relational'
import { isLob, type CommonType } from '../sql/sql-types'
import { identifier, OrmExporter, uniqueNames, type Column, type Model, type Relation, type Table } from './orm-exporter'

/** A Prisma scalar and its native type attribute. */
export type PrismaType = [scalar: string, native?: string]

const ACTIONS = { cascade: 'Cascade', restrict: 'Restrict', 'set null': 'SetNull', 'set default': 'SetDefault', 'no action': 'NoAction' }
/** Names Prisma refuses for a model or an enum: JavaScript words and its own types. */
const RESERVED = ('PrismaClient String Boolean Int BigInt Float Decimal DateTime Json Bytes Unsupported model enum type view datasource generator '
  + 'async await break case catch class const continue debugger default delete do else export extends false finally for function if implements '
  + 'import in instanceof interface let new null package private protected public return super switch this throw true try typeof var void while with yield').split(' ')

const text = (value: string) => JSON.stringify(value)
/** Prisma names start with a letter. */
const word = (name: string) => identifier(name).replace(/^(?![A-Za-z])/, 'x_')
const mapped = (written: string, real: string, block = false) => (written === real ? '' : ` ${block ? '@@' : '@'}map(${text(real)})`)
const doc = (note: string | undefined, indent: string) => (note ? note.split('\n').map((line) => `${indent}/// ${line}\n`).join('') : '')

/** schema.prisma as Prisma 7 reads it; Prisma 8 can adopt it too. */
export abstract class PrismaExporter extends OrmExporter {
  abstract readonly id: string
  protected abstract readonly provider: string
  protected readonly filename = 'schema.prisma'
  protected abstract readonly types: Record<CommonType, PrismaType>
  protected readonly enums: boolean = true
  protected readonly lists: boolean = false
  /** schema used by tables written without one; null when schemas are not supported */
  protected readonly defaultSpace: string | null = null
  protected readonly indexTypes: Record<string, string> = {}
  protected abstract readonly uuidDefault: string

  get label() {
    return `Prisma (${this.database})`
  }

  /** Whether Prisma accepts this index type on these columns. */
  protected supportsIndex(_type: string, _columns: Column[]): boolean {
    return true
  }

  /** A default that only the database can evaluate. */
  protected expression(value: string, _column: Column): string {
    return `dbgenerated(${text(value)})`
  }

  private scalar(column: Column, where: string, warn: Warn): PrismaType {
    const found = this.types[column.kind as CommonType]
    if (!found) {
      warn('export.unknownType', { where, type: column.type })
      return [`Unsupported(${text(column.type)})`]
    }
    const [scalar, native] = found
    if (!column.args || !native || !['varchar', 'char', 'string', 'decimal'].includes(column.kind)) return found
    return [scalar, `${native.replace(/\(.*\)/, '')}(${this.sizeArgs(column.args)})`]
  }

  protected sizeArgs(args: string): string {
    return args
  }

  private defaultValue(column: Column, scalar: string, values: Map<string, string> | undefined, list: boolean): string {
    const value = column.def!
    const low = value.toLowerCase()
    if (/^(big)?serial(_unsigned)?$/.test(column.kind)) return 'autoincrement()'
    if (/^(now\(\)|current_timestamp(\(\))?)$/.test(low)) return 'now()'
    if (/^(uuid\(\)|gen_random_uuid\(\)|newid\(\))$/.test(low)) return `dbgenerated(${text(this.uuidDefault)})`
    if (values && !list) return values.get(unquote(value)) ?? this.expression(value, column)
    if (list) return this.expression(value, column)
    const literal = /^['"]/.test(value)
    if (scalar === 'Boolean' && (low === 'true' || low === 'false')) return low
    if (['Int', 'BigInt', 'Float', 'Decimal'].includes(scalar) && /^-?\d+(\.\d+)?$/.test(value)) return value
    if ((scalar === 'String' || scalar === 'Json') && literal) return this.textDefault(unquote(value), column)
    return this.expression(value, column)
  }

  protected textDefault(value: string, _column: Column): string {
    return text(value)
  }

  protected write({ tables, relations, name }: Model, schema: Schema, warn: Warn): string {
    const spaces = this.defaultSpace && tables.some((t) => t.space) ? [...new Set([this.defaultSpace, ...tables.flatMap((t) => t.space ?? [])])] : []
    const space = (t: Table) => (spaces.length ? `  @@schema(${text(t.space ?? this.defaultSpace!)})\n` : '')
    const typeName = uniqueNames(RESERVED)
    const models = new Map(tables.map((t) => {
      const short = word(t.short)
      return [t.name, typeName(!spaces.length && t.space ? word(`${t.space}_${t.short}`) : short)]
    }))
    if (!this.defaultSpace) for (const t of tables) if (t.space) warn('export.ormSchema', { table: t.name, database: this.database })

    const enums = new Map<string, { name: string; values: Map<string, string>; block: string }>()
    const enumOf = (column: Column, table: Table) => {
      const { name: real, values } = column.enum!
      let found = enums.get(real)
      if (!found) {
        const id = typeName(word(real))
        const value = uniqueNames()
        const names = new Map(values.map((v) => [v, value(word(v))]))
        const lines = [...names].map(([v, n]) => `  ${n}${mapped(n, v)}\n`).join('')
        const tail = mapped(id, real, true)
        found = { name: id, values: names, block: `enum ${id} {\n${lines}${tail ? `\n ${tail}\n` : ''}${space(table)}}` }
        enums.set(real, found)
      }
      return found
    }

    // a model needs a primary key or a unique, required column set
    const keyless = new Set(tables.filter((t) => !t.pk.length && !t.uniques.some((u) => u.columns.every((c) => !t.columns.find((x) => x.name === c)!.nullable))).map((t) => t.name))
    const fieldNames = new Map(tables.map((t) => {
      const field = uniqueNames()
      return [t.name, new Map(t.columns.map((c) => [c.name, field(word(c.name))]))]
    }))
    const scalars = new Map<string, string>()

    const blocks = tables.map((t) => {
      const field = (column: string) => fieldNames.get(t.name)!.get(column)!
      const list = (columns: string[]) => `[${columns.map(field).join(', ')}]`
      const rows = t.columns.map((c): [string, string, string, string?] => {
        const where = `${t.name}.${c.name}`
        const isList = c.array && this.lists
        const found = c.enum && this.enums && (!c.array || isList) ? enumOf(c, t) : undefined
        if (c.enum && !found) warn('export.prismaEnum', { where, database: this.database })
        // SQL Server keeps an enum as a string
        let [scalar, native] = found ? [found.name] : this.scalar(c.enum && !this.enums ? { ...c, kind: 'string' } : c, where, warn)
        const values = found?.values
        if (c.array && !this.lists) {
          warn('export.noArray', { where, database: this.database })
          ;[scalar, native] = this.types.json
        }
        scalars.set(where, `${scalar}${isList ? '[]' : ''} ${native ?? ''}`)
        const optional = c.nullable && !t.pk.includes(c.name) && !isList
        const attributes: string[] = []
        if (t.pk.length === 1 && t.pk[0] === c.name) attributes.push('@id')
        const unique = t.uniques.find((u) => u.columns.length === 1 && u.columns[0] === c.name)
        if (unique && !attributes.includes('@id')) attributes.push(unique.name ? `@unique(map: ${text(unique.name)})` : '@unique')
        if (/^(big)?serial(_unsigned)?$/.test(c.kind)) attributes.push('@default(autoincrement())')
        else if (c.def != null && !/^null$/i.test(c.def)) attributes.push(`@default(${this.defaultValue(c, scalar, values, isList)})`)
        if (native) attributes.push(`@db.${native}`)
        const written = field(c.name)
        if (written !== c.name) attributes.push(`@map(${text(c.name)})`)
        return [written, `${scalar}${isList ? '[]' : optional ? '?' : ''}`, attributes.join(' '), c.note]
      })
      const linked = relations.filter((r) => !keyless.has(r.child.name) && !keyless.has(r.parent.name))
      for (const r of linked.filter((r) => r.child === t)) {
        const references = r.references.map((c) => fieldNames.get(r.parent.name)!.get(c)!)
        rows.push([r.field, `${models.get(r.parent.name)}${r.optional ? '?' : ''}`,
          `@relation(${text(r.name)}, fields: ${list(r.columns)}, references: [${references.join(', ')}], onDelete: ${ACTIONS[r.onDelete]}, onUpdate: ${ACTIONS[r.onUpdate]}, map: ${text(r.name)})`])
      }
      for (const r of linked.filter((r) => r.parent === t))
        rows.push([r.back, `${models.get(r.child.name)}${r.one ? '?' : '[]'}`, `@relation(${text(r.name)})`])

      const attributes: string[] = []
      if (t.pk.length > 1) attributes.push(`@@id(${list(t.pk)})`)
      const done = [t.pk.join('\n')]
      for (const u of t.uniques) {
        if (done.includes(u.columns.join('\n'))) continue
        done.push(u.columns.join('\n'))
        if (u.columns.length > 1) attributes.push(`@@unique(${list(u.columns)}, map: ${text(u.name ?? name('uq', t.short, ...u.columns))})`)
      }
      for (const index of t.indexes) {
        if (isConstraint(index)) continue
        if (index.columns.some(isExpression)) {
          warn('export.indexExpression', { table: t.name, database: 'Prisma' })
          continue
        }
        if (index.columns.some((c) => !fieldNames.get(t.name)!.has(c))) continue
        const indexed = index.columns.map((c) => t.columns.find((x) => x.name === c)!)
        const long = !this.lobKeys() && indexed.find((c) => isLob(c.kind.toUpperCase()) || c.kind === 'blob' || (c.array && !this.lists))
        if (long) {
          warn('export.lobKey', { where: `${t.name}.${long.name}`, type: long.type, database: this.database })
          continue
        }
        if (index.where) {
          warn(index.unique ? 'export.partialUnique' : 'export.partialIndex', { table: t.name, database: 'Prisma' })
          if (index.unique) continue
        }
        const label = text(index.name ?? name(index.unique ? 'uq' : 'idx', t.short, ...index.columns))
        const wanted = specialType(index)
        const type = wanted && this.supportsIndex(wanted, indexed) ? this.indexTypes[wanted] : undefined
        if (wanted && !type) warn('export.ormIndexType', { table: t.name, type: wanted, orm: this.label })
        if (wanted === 'fulltext' && type) attributes.push(`@@fulltext(${list(index.columns)}, map: ${label})`)
        else if (index.unique) attributes.push(`@@unique(${list(index.columns)}, map: ${label})`)
        else attributes.push(`@@index(${list(index.columns)}, map: ${label}${type ? `, type: ${type}` : ''})`)
      }
      if (t.checks.length || t.columns.some((c) => c.check)) warn('export.ormChecks', { table: t.name, orm: 'Prisma' })
      if (keyless.has(t.name)) {
        warn('export.prismaNoKey', { table: t.name })
        attributes.push('@@ignore')
      }
      const widths = [0, 1].map((i) => Math.max(...rows.map((r) => (r[i] as string).length)))
      const lines = rows.map(([a, b, c, note]) => `${doc(note, '  ')}  ${a.padEnd(widths[0])} ${b.padEnd(widths[1])} ${c}`.trimEnd())
      const tail = [...attributes.map((a) => `  ${a}\n`), mapped(models.get(t.name)!, t.short, true).replace(/^ (.*)$/, '  $1\n'), space(t)].join('')
      return `${doc(t.note, '')}model ${models.get(t.name)} {\n${lines.join('\n')}\n${tail ? `\n${tail}` : ''}}`
    })

    // Prisma refuses a relation whose two sides differ in type
    const mismatch = relations.filter((r: Relation) => r.columns.some((c, i) => scalars.get(`${r.child.name}.${c}`) !== scalars.get(`${r.parent.name}.${r.references[i]}`)))
    if (mismatch.length) {
      for (const r of mismatch) warn('export.prismaRelation' satisfies MessageKey, { where: `${r.child.name}(${r.columns.join(', ')})` })
      return this.write({ tables, relations: relations.filter((r) => !mismatch.includes(r)), name }, schema, warn)
    }
    if (tables.some((t) => t.records.length)) warn('export.ormRecords', { orm: 'Prisma' })

    const head = [
      'generator client {\n  provider = "prisma-client"\n  output   = "../generated/prisma"\n}',
      `datasource db {\n  provider = ${text(this.provider)}\n${spaces.length ? `  schemas  = [${spaces.map(text).join(', ')}]\n` : ''}}`,
    ]
    return [...head, ...[...enums.values()].map((e) => e.block), ...blocks].join('\n\n')
  }
}
