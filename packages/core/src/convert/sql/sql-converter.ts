import { createWarnings, translate, DEFAULT_LOCALE, type Locale, type MessageKey, type Warn } from '../../i18n'
import { isExpression, splitName, unquote } from '../../schema/names'
import type { Actions, EnumInfo, Ref, Schema } from '../../schema/model'
import { Converter, type ExportResult } from '../converter'
import { quoteColumns } from '../expression'
import type { ImportIndex, ImportModel } from '../import/model'
import type { Cursor } from './cursor'
import { readSql, type SchemaLookup, type SqlSyntax } from './sql-reader'
import { isLob, splitType, type BaseType, type ForeignKey, type SqlColumn } from './sql-types'
import { isConstraint, isKey, lower, namer, parentsFirst, sameList, sameSet, specialType, type LoweredTable } from '../relational'

export interface IndexSpec {
  /** already quoted */
  name: string
  table: string
  columns: string
  unique: boolean
  type?: string
}
export interface IdentityColumn {
  /** for a sequence, unquoted */
  name: string
  soleKey: boolean
  /** first value the sample rows leave free */
  next: number
  where: string
}

export abstract class SqlConverter extends Converter implements SqlSyntax {
  abstract readonly id: string
  protected abstract readonly types: Record<BaseType, string>

  // lexical rules, standard SQL unless a subclass says otherwise
  readonly lineComment: RegExp = /--[^\n]*/y
  readonly stringPattern: RegExp = /[Nn]?'(?:''|[^'])*'/y
  readonly identPatterns: readonly RegExp[] = [/"(?:""|[^"])*"|`(?:``|[^`])*`/y]

  // what the database supports
  protected readonly supportsArrays: boolean = false
  protected readonly createsEnumTypes: boolean = false
  protected readonly checksEnums: boolean = false
  protected readonly allowsLobKeys: boolean = false
  protected readonly filtersNullableUnique: boolean = false
  protected readonly partialIndexes: boolean = false
  protected readonly nameLimit: number = 60
  protected readonly uuidExpression: string = 'gen_random_uuid()'
  protected readonly indexTypes: readonly string[] = []
  protected readonly enumClashesWithTable: boolean = false
  /** foreign keys are written inside CREATE TABLE, so referenced tables come first */
  protected readonly inlineForeignKeys: boolean = false

  export(schema: Schema, locale: Locale): ExportResult {
    const { sql, warnings } = this.toSql(schema, locale)
    return { text: sql, warnings, filename: `erdy-${this.id}.sql` }
  }

  protected read(source: string, locale: Locale): ImportModel {
    const model = readSql(source, this, locale)
    this.finishImport(model, source)
    return model
  }

  /** What only this database writes in a script, applied to what was read. */
  protected finishImport(_model: ImportModel, _source: string): void {}

  unescapeString(value: string): string {
    return value
  }

  readStatement(_c: Cursor, _lookup: SchemaLookup): void {}

  isImplicitIndex(_index: ImportIndex, _foreignKey?: string): boolean {
    return false
  }

  protected abstract quote(name: string): string

  protected abstract scalarEnumType(values: string[], name: string): string

  /** An expression as a key part; null when the database cannot index one. */
  protected keyExpression(expression: string): string | null {
    return expression
  }

  protected partialCondition(condition: string, _unique: boolean, _columns: SqlColumn[], _indexed: string[]): string {
    return condition
  }

  protected indexStatement({ name, table, columns, unique }: IndexSpec, _warn: Warn): string {
    return `CREATE ${unique ? 'UNIQUE ' : ''}INDEX ${name} ON ${table} (${columns});`
  }

  /** A string for a date or time column. */
  protected temporalLiteral(value: string, _type: string): string {
    return this.literal(value)
  }

  protected arrayLiteral(values: string[]): string | null {
    return values.length ? `ARRAY[${values.join(', ')}]` : null
  }

  /** Why the database cannot have this foreign key; null when it can. */
  protected rejectsForeignKey(_fk: ForeignKey, _tables: Map<string, LoweredTable>, _cycle: boolean): MessageKey | null {
    return null
  }

  /** What follows an auto-increment column, and the statement its table needs first. */
  protected identityColumn(_column: IdentityColumn, _warn: Warn): { suffix: string; setup?: string; isKey?: boolean } {
    return { suffix: '' }
  }

  protected canIndex(_type: string): boolean {
    return true
  }

  /** Comment lines under the title of the script. */
  protected headerNotes(_locale: Locale, _foreignKeys: number): string[] {
    return []
  }

  /** Whether schema.table has to be written as schema_table. */
  protected prefixesSchemas(_fks: ForeignKey[], _warn: Warn): boolean {
    return false
  }

  /** Lets sample rows set auto-increment columns. */
  protected aroundInserts(inserts: string[], _table: string, _identity: string[]): string[] {
    return inserts
  }

  private recordValue(value: unknown, type: string): string {
    if (value == null) return 'NULL'
    if (typeof value === 'boolean') return this.booleanValue(value)
    if (typeof value === 'number' || typeof value === 'bigint') return String(value)
    const { base, array } = splitType(type)
    if (Array.isArray(value) && array && this.supportsArrays) {
      const out = this.arrayLiteral(value.map((item) => this.recordValue(item, base)))
      if (out) return out
    }
    if (typeof value === 'object') return this.literal(JSON.stringify(value))
    const text = String(value)
    if (/^(now\(\)|current_timestamp(\(\))?)$/i.test(text)) return 'CURRENT_TIMESTAMP'
    return ['date', 'datetime', 'timestamptz'].includes(base) ? this.temporalLiteral(text, base) : this.literal(text)
  }

  protected literal(value: string): string {
    return `'${value.replaceAll("'", "''")}'`
  }

  protected sizeArgs(args: string): string {
    return args
  }

  protected booleanValue(value: boolean): string {
    return value ? 'TRUE' : 'FALSE'
  }

  protected uuidDefault(_warn: Warn, _where: string): string {
    return this.uuidExpression
  }

  /** Last say on a translated default. */
  protected adjustDefault(value: string, _type: string): string {
    return value
  }

  /** null drops the clause. */
  protected referentialAction(_event: 'DELETE' | 'UPDATE', action: string, _warn: Warn, _where: string): string | null {
    return action
  }

  protected limitCascade(fk: ForeignKey, _accepted: ForeignKey[], _warn: Warn, _where: string): Ref {
    return fk.ref
  }

  protected grant(_child: string, _parent: string, _qualify: (table: string) => string, _warn: Warn): string | null {
    return null
  }

  protected createSchema(space: string, _warn: Warn): string | null {
    return `CREATE SCHEMA IF NOT EXISTS ${this.quote(space)};`
  }

  /** Comment written inside the column or table definition; empty when the database has none. */
  protected columnCommentClause(_text: string): string {
    return ''
  }

  protected tableCommentClause(_text: string): string {
    return ''
  }

  protected commentStatement(_table: string, column: string | null, text: string, target: string): string {
    return `COMMENT ON ${column ? 'COLUMN' : 'TABLE'} ${target} IS ${this.literal(text)};`
  }

  /** Makes a constraint name acceptable before it is shortened. */
  protected plainName(name: string): string {
    return name
  }

  protected columnType(col: { type?: string }, warn: Warn, where: string): string {
    if (!col.type) {
      warn('export.noType', { where })
      return this.types.string
    }
    const { base, args, array } = splitType(col.type)
    if (array && !this.supportsArrays) {
      warn('export.noArray', { where, database: this.label })
      return this.types.json
    }
    if (!Object.hasOwn(this.types, base)) {
      warn('export.unknownType', { where, type: col.type })
      return col.type
    }
    let out = this.types[base as BaseType]
    if (args && ['varchar', 'char', 'decimal', 'string'].includes(base)) out = `${out.replace(/\(.*\)/, '')}(${this.sizeArgs(args)})`
    else if (base === 'varchar') out += '(255)'
    return array ? `${out}[]` : out
  }

  protected enumType(col: SqlColumn & { enum: EnumInfo }, warn: Warn, where: string): string {
    if ((col.base ?? '').endsWith('[]')) return this.columnType({ type: col.base }, warn, where)
    return this.scalarEnumType(col.enum.values, col.enum.name)
  }

  private defaultValue(value: string, type: string, warn: Warn, where: string): string {
    const low = value.toLowerCase()
    let out = value
    if (/^(now\(\)|current_timestamp(\(\))?)$/.test(low)) out = 'CURRENT_TIMESTAMP'
    else if (low === 'true' || low === 'false') out = this.booleanValue(low === 'true')
    else if (low === 'null') out = 'NULL'
    else if (/^(uuid\(\)|gen_random_uuid\(\)|newid\(\))$/.test(low)) out = this.uuidDefault(warn, where)
    else if (/^".*"$/.test(value)) out = `'${value.slice(1, -1).replace(/\\(["\\])/g, '$1').replaceAll("'", "''")}'`
    return this.adjustDefault(out, type)
  }

  private actions(ref: Actions, warn: Warn, where: string): string {
    let out = ''
    for (const [event, action] of [['DELETE', ref.onDelete], ['UPDATE', ref.onUpdate]] as const) {
      if (!action) continue
      const value = this.referentialAction(event, action.toUpperCase(), warn, where)
      if (value) out += ` ON ${event} ${value}`
    }
    return out
  }

  private flatten({ tables, fks }: ReturnType<typeof lower>, warn: Warn): ReturnType<typeof lower> {
    const names = new Map<string, string>()
    const used = new Set([...tables.keys()].filter((n) => !splitName(n)[0]).map((n) => n.toLowerCase()))
    for (const full of tables.keys()) {
      const [space, short] = splitName(full)
      if (!space) continue
      let flat = `${space}_${short}`
      while (used.has(flat.toLowerCase())) flat += '_2'
      used.add(flat.toLowerCase())
      names.set(full, flat)
      warn('export.ormSchema', { table: full, database: this.label })
    }
    const flat = (name: string) => names.get(name) ?? name
    return {
      tables: new Map([...tables.values()].map((t) => [flat(t.name), { ...t, name: flat(t.name) }])),
      fks: fks.map(({ child, parent, ref }) => ({ child: { ...child, table: flat(child.table) }, parent: { ...parent, table: flat(parent.table) }, ref })),
    }
  }

  toSql(schema: Schema, locale: Locale = DEFAULT_LOCALE): { sql: string; warnings: string[] } {
    const warnings = createWarnings(locale)
    const { warn } = warnings
    const q = (n: string) => this.quote(n)
    const qt = (table: string) => splitName(table).filter(Boolean).map((part) => q(part!)).join('.')
    const list = (cols: string[]) => cols.map(q).join(', ')
    const name = namer(this.nameLimit, (n) => this.plainName(n))
    const lowered = lower(schema, warn)
    const { tables, fks } = this.prefixesSchemas(lowered.fks, warn) ? this.flatten(lowered, warn) : lowered
    const inline = new Map<string, string[]>()
    let ordered = [...tables.values()]
    const grants = new Set<string>()
    const cascading: ForeignKey[] = []
    const foreignKey = (fk: ForeignKey) => {
      const { child, parent } = fk
      const where = `${child.table}(${child.columns.join(', ')})`
      if (!isKey(tables.get(parent.table)!, parent.columns))
        warn('export.fkNotKey', { where, target: `${parent.table}(${parent.columns.join(', ')})` })
      const ref = this.limitCascade(fk, cascading, warn, where)
      const grant = this.grant(child.table, parent.table, qt, warn)
      if (grant) grants.add(grant)
      const id = splitName(child.table).filter(Boolean).join('_')
      return `CONSTRAINT ${q(name('fk', id, ...child.columns))}\n  FOREIGN KEY (${list(child.columns)}) REFERENCES ${qt(parent.table)} (${list(parent.columns)})${this.actions(ref, warn, where)}`
    }
    if (this.inlineForeignKeys) {
      const { order, cyclic } = parentsFirst(tables, fks)
      ordered = order
      for (const fk of fks) {
        const reason = this.rejectsForeignKey(fk, tables, cyclic.has(fk))
        if (reason) {
          warn(reason, { where: `${fk.child.table}(${fk.child.columns.join(', ')})`, database: this.label })
          continue
        }
        inline.set(fk.child.table, [...(inline.get(fk.child.table) ?? []), foreignKey(fk).replace('\n  ', ' ')])
      }
    }

    const enums = new Map<string, string[]>()
    const spaces = new Set<string>()
    const creates: string[] = []
    const indexes: string[] = []
    const inserts: string[] = []
    const comments: string[] = []
    const comment = (table: string, column: string | null, text: string) => {
      comments.push(this.commentStatement(table, column, text, `${qt(table)}${column ? `.${q(column)}` : ''}`))
    }

    for (const t of ordered) {
      if (!t.columns.length) {
        warn('export.emptyTable', { table: t.name })
        continue
      }
      const [space, short] = splitName(t.name)
      if (space) spaces.add(space)
      const id = space ? `${space}_${short}` : short
      const types: Record<string, string> = {}
      const checks: string[] = []
      const sqlText = (code: string) => quoteColumns(code, [...t.columns, t], q)
      let keyDeclared = false
      const lines = t.columns.map((c) => {
        const where = `${t.name}.${c.name}`
        const type = (types[c.name] = c.enum
          ? this.enumType({ ...c, enum: c.enum }, warn, where)
          : this.columnType(c.base ? { ...c, type: c.base } : c, warn, where))
        const scalarEnum = c.enum && !c.base!.endsWith('[]')
        if (c.enum && this.createsEnumTypes) {
          enums.set(c.enum.name, c.enum.values)
          if (this.enumClashesWithTable && tables.has(c.enum.name)) warn('export.enumName', { name: c.enum.name })
        }
        if (scalarEnum && this.checksEnums)
          checks.push(`CONSTRAINT ${q(name('ck', id, c.name))} CHECK (${q(c.name)} IN (${c.enum!.values.map((v) => this.literal(v)).join(', ')}))`)
        if (c.check) checks.push(`CONSTRAINT ${q(name('ck', id, c.name))} CHECK (${sqlText(c.check)})`)
        let line = `${q(c.name)} ${type}`
        if (c.def != null) {
          const value = scalarEnum && !/^null$/i.test(c.def)
            ? this.literal(unquote(c.def))
            : this.defaultValue(c.def, type, warn, where)
          line += ` DEFAULT ${value}`
        }
        if (!c.nullable || c.pk) line += ' NOT NULL'
        if (/^(big)?serial$/i.test(c.type) && c.def == null) {
          const values = t.records.map((row) => Number(row[c.name])).filter(Number.isFinite)
          const identity = this.identityColumn({ name: name('seq', id, c.name), soleKey: sameList(t.pk, [c.name]), next: Math.max(0, ...values) + 1, where }, warn)
          line += identity.suffix
          if (identity.setup) creates.push(identity.setup)
          if (identity.isKey) keyDeclared = true
        }
        if (c.note) {
          const inline = this.columnCommentClause(c.note)
          if (inline) line += inline
          else comment(t.name, c.name, c.note)
        }
        return line
      })
      const leftOut = (cols: string[]) => {
        const column = cols.find((c) => !isExpression(c) && !this.canIndex(types[c]))
        if (column) warn('export.noIndex', { where: `${t.name}.${column}`, type: types[column], database: this.label })
        return !!column
      }
      const checkKey = (cols: string[]) => {
        if (!this.allowsLobKeys)
          for (const c of cols)
            if (isLob(types[c] ?? '')) warn('export.lobKey', { where: `${t.name}.${c}`, type: types[c], database: this.label })
      }
      if (t.pk.length && !keyDeclared) {
        checkKey(t.pk)
        lines.push(`CONSTRAINT ${q(name('pk', id))} PRIMARY KEY (${list(t.pk)})`)
      }
      const done = t.pk.length ? [t.pk] : []
      for (const { columns: cols, name: given } of t.uniques) {
        // one constraint per column set
        if (done.some((d) => sameList(d, cols))) continue
        done.push(cols)
        if (leftOut(cols)) continue
        checkKey(cols)
        const uq = q(name(...(given ? [given] : ['uq', id, ...cols])))
        const nullable = cols.some((c) => t.columns.find((x) => x.name === c)?.nullable)
        const referenced = fks.some((f) => f.parent.table === t.name && sameSet(f.parent.columns, cols))
        if (this.filtersNullableUnique && nullable && !referenced)
          indexes.push(`CREATE UNIQUE INDEX ${uq} ON ${qt(t.name)} (${list(cols)}) WHERE ${cols.map((c) => `${q(c)} IS NOT NULL`).join(' AND ')};`)
        else lines.push(`CONSTRAINT ${uq} UNIQUE (${list(cols)})`)
      }
      for (const expr of t.checks) checks.push(`CONSTRAINT ${q(name('ck', id))} CHECK (${sqlText(expr)})`)
      lines.push(...checks, ...(inline.get(t.name) ?? []))
      const tail = t.note ? this.tableCommentClause(t.note) : ''
      if (t.note && !tail) comment(t.name, null, t.note)
      creates.push(`CREATE TABLE ${qt(t.name)} (\n  ${lines.join(',\n  ')}\n)${tail};`)

      for (const index of t.indexes) {
        const { columns: cols, unique, name: given, where } = index
        if (isConstraint(index) || cols.some((c) => !isExpression(c) && !types[c])) continue
        let type = specialType(index)
        if (type && !this.indexTypes.includes(type)) {
          warn('export.indexType', { table: t.name, type, database: this.label })
          type = undefined
        }
        if (leftOut(cols)) continue
        const parts = cols.map((c) => (isExpression(c) ? this.keyExpression(sqlText(c)) : q(c)))
        if (parts.includes(null)) {
          warn('export.indexExpression', { table: t.name, database: this.label })
          continue
        }
        if (where && !this.partialIndexes) {
          // a unique index over every row would reject valid data
          warn(unique ? 'export.partialUnique' : 'export.partialIndex', { table: t.name, database: this.label })
          if (unique) continue
        }
        const condition = this.partialIndexes ? where : undefined
        // keys already have an index; Oracle rejects a duplicate
        if (!type && !unique && !condition) {
          if (done.some((d) => sameList(d, cols))) continue
          done.push(cols)
        }
        checkKey(cols.filter((c) => !isExpression(c)))
        const label = q(name(...(given ? [given] : [unique ? 'uq' : 'idx', id, ...cols])))
        const statement = this.indexStatement({ name: label, table: qt(t.name), columns: parts.join(', '), unique, type }, warn)
        indexes.push(condition ? statement.replace(/;$/, ` WHERE ${this.partialCondition(sqlText(condition), unique, t.columns, cols)};`) : statement)
      }

      const identity = new Set<string>()
      const rows = t.records.map((row) => {
        const given = t.columns.filter((c) => Object.hasOwn(row, c.name))
        for (const c of given) if (/^(big)?serial$/i.test(c.type)) identity.add(c.name)
        const values = given.map((c) => this.recordValue(row[c.name], c.base ?? c.type))
        return `INSERT INTO ${qt(t.name)} (${list(given.map((c) => c.name))}) VALUES (${values.join(', ')});`
      })
      if (rows.length) inserts.push(this.aroundInserts(rows, t.name, [...identity]).join('\n'))
    }

    const alters = this.inlineForeignKeys ? [] : fks.map((fk) => `ALTER TABLE ${qt(fk.child.table)} ADD ${foreignKey(fk)};`)
    const typeDefs = [...enums].map(([type, values]) => `CREATE TYPE ${q(type)} AS ENUM (${values.map((v) => this.literal(v)).join(', ')});`)
    const schemas = [...spaces].flatMap((space) => this.createSchema(space, warn) ?? [])

    const { name: projectName = '', note: projectNote = '' } = schema.project ?? {}
    const about = [projectName, ...projectNote.split('\n')].filter(Boolean).map((line) => `-- ${line}`)
    const header = [`-- ${this.label}`, ...about, ...this.headerNotes(locale, fks.length).map((line) => `-- ${line}`), ...warnings.list().map((w) => `-- ${translate(locale, 'note.prefix', { text: w })}`)].join('\n')
    const sql = [header, schemas.join('\n'), typeDefs.join('\n'), ...creates, indexes.join('\n'), inserts.join('\n\n'), [...grants].join('\n'), alters.join('\n\n'), comments.join('\n')]
      .filter(Boolean).join('\n\n') + '\n'
    return { sql, warnings: warnings.list() }
  }
}
