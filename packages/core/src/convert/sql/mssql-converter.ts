import type { SqlColumn } from './sql-types'
import type { Warn } from '../../messages'
import { splitName } from '../../schema/names'
import type { Ref } from '../../schema/model'
import type { Cursor } from './cursor'
import type { SchemaLookup } from './sql-reader'
import type { BaseType, ForeignKey } from './sql-types'
import { SqlConverter } from './sql-converter'
import { reachedTwice } from '../relational'

export class MssqlConverter extends SqlConverter {
  protected readonly partialIndexes = true

  // NULLs are equal to each other in a SQL Server unique index
  protected partialCondition(condition: string, unique: boolean, columns: SqlColumn[], indexed: string[]) {
    const nullable = unique ? indexed.filter((n) => columns.some((c) => c.name === n && c.nullable)) : []
    return [condition, ...nullable.map((c) => `${this.quote(c)} IS NOT NULL`)].join(' AND ')
  }
  readonly id = 'mssql'
  readonly label = 'SQL Server'

  protected readonly types: Record<BaseType, string> = {
    int: 'INT',
    bigint: 'BIGINT',
    smallint: 'SMALLINT',
    serial: 'INT IDENTITY(1,1)',
    bigserial: 'BIGINT IDENTITY(1,1)',
    string: 'NVARCHAR(255)',
    varchar: 'NVARCHAR',
    char: 'NCHAR',
    text: 'NVARCHAR(MAX)',
    bool: 'BIT',
    datetime: 'DATETIME2',
    timestamptz: 'DATETIMEOFFSET',
    date: 'DATE',
    time: 'TIME',
    decimal: 'DECIMAL',
    float: 'FLOAT',
    real: 'REAL',
    uuid: 'UNIQUEIDENTIFIER',
    json: 'NVARCHAR(MAX)',
    jsonb: 'NVARCHAR(MAX)',
    blob: 'VARBINARY(MAX)',
    tinyint: 'SMALLINT',
    tinyint_unsigned: 'TINYINT',
    smallint_unsigned: 'INT',
    int_unsigned: 'BIGINT',
    bigint_unsigned: 'DECIMAL(20,0)',
    serial_unsigned: 'BIGINT IDENTITY(1,1)',
    bigserial_unsigned: 'BIGINT IDENTITY(1,1)',
    varbinary: 'VARBINARY',
  }

  readonly identPatterns = [/"(?:""|[^"])*"|`(?:``|[^`])*`/y, /\[(?:\]\]|[^\]])*\]/y]
  protected readonly checksEnums = true
  // a UNIQUE constraint allows a single NULL
  protected readonly filtersNullableUnique = true
  protected readonly uuidExpression = 'NEWID()'

  protected readonly maxFraction = 7

  protected sizedKeyType(type: string) {
    return /VARBINARY/.test(type) ? 'VARBINARY(255)' : 'NVARCHAR(255)'
  }

  protected longIndexPart(): string | null {
    return null
  }

  // length and precision have to be the same too
  protected keyTypesMatch(child: string, parent: string) {
    const exact = (type: string) => type.replace(/ IDENTITY\(1,1\)$/, '')
    return exact(child) === exact(parent)
  }

  // needs a computed column, which the schema does not describe
  protected keyExpression(): string | null {
    return null
  }

  protected aroundInserts(inserts: string[], table: string, identity: string[]) {
    if (!identity.length) return inserts
    const name = table.split('.').map((part) => this.quote(part)).join('.')
    return [`SET IDENTITY_INSERT ${name} ON;`, ...inserts, `SET IDENTITY_INSERT ${name} OFF;`]
  }

  // table and column notes are saved as extended properties
  readStatement(c: Cursor, { table: findTable, column }: SchemaLookup) {
    if (!c.tokens.some((t) => /^sp_addextendedproperty$/i.test(t.value))) return
    const strings = c.tokens.filter((t) => t.kind === 'string').map((t) => t.value)
    if (strings[0] !== 'MS_Description') return
    const [, text, , schema, , name, , col] = strings
    const table = findTable([schema, name])
    if (!table) return
    if (!col) table.note = text
    else if (column(table, col)) column(table, col)!.note = text
  }

  protected quote(name: string) {
    return `[${name.replaceAll(']', ']]')}]`
  }

  // N'...' keeps non-ASCII text intact
  protected literal(value: string) {
    return `N${super.literal(value)}`
  }

  protected adjustDefault(value: string) {
    return value.startsWith("'") ? `N${value}` : value
  }

  protected sizeArgs(args: string) {
    return args.toLowerCase() === 'max' ? 'MAX' : args
  }

  protected scalarEnumType(values: string[]) {
    return `NVARCHAR(${Math.max(1, ...values.map((v) => v.length))})`
  }

  protected booleanValue(value: boolean) {
    return value ? '1' : '0'
  }

  protected referentialAction(_event: 'DELETE' | 'UPDATE', action: string) {
    return action === 'RESTRICT' ? 'NO ACTION' : action
  }

  // cascade paths and cycles are rejected, so such a key loses its actions
  protected limitCascade(fk: ForeignKey, accepted: ForeignKey[], warn: Warn, where: string): Ref {
    if (reachedTwice([...accepted, fk])) {
      warn('export.mssqlCascade', { where })
      return { ...fk.ref, onDelete: undefined, onUpdate: undefined }
    }
    accepted.push(fk)
    return fk.ref
  }

  protected createSchema(space: string) {
    return `EXEC(${this.literal(`CREATE SCHEMA ${this.quote(space)}`)});`
  }

  protected commentStatement(table: string, column: string | null, text: string) {
    const [space, short] = splitName(table)
    const level = column ? `, N'COLUMN', ${this.literal(column)}` : ''
    return `EXEC sp_addextendedproperty N'MS_Description', ${this.literal(text)}, N'SCHEMA', ${this.literal(space ?? 'dbo')}, N'TABLE', ${this.literal(short)}${level};`
  }
}
