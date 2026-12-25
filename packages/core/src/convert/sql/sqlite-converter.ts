import { translate, type Locale, type Warn } from '../../i18n'
import type { ImportModel } from '../import/model'
import type { BaseType } from './sql-types'
import { SqlConverter, type IdentityColumn } from './sql-converter'

const RANDOM_ID = /^lower\(hex\(randomblob\(16\)\)\)$/i

/** Also for Turso and Cloudflare D1. */
export class SqliteConverter extends SqlConverter {
  protected readonly partialIndexes = true
  readonly id = 'sqlite'
  readonly label = 'SQLite'

  // the declared names pick the column affinity; "JSON" or "UUID" would make it numeric
  protected readonly types: Record<BaseType, string> = {
    int: 'INTEGER',
    bigint: 'INTEGER',
    smallint: 'INTEGER',
    serial: 'INTEGER',
    bigserial: 'INTEGER',
    string: 'TEXT',
    varchar: 'VARCHAR',
    char: 'CHAR',
    text: 'TEXT',
    bool: 'BOOLEAN',
    datetime: 'DATETIME',
    timestamptz: 'DATETIME',
    date: 'DATE',
    time: 'TIME',
    decimal: 'DECIMAL',
    float: 'REAL',
    real: 'REAL',
    uuid: 'TEXT',
    json: 'TEXT',
    jsonb: 'TEXT',
    blob: 'BLOB',
    tinyint: 'INTEGER',
    tinyint_unsigned: 'INTEGER',
    smallint_unsigned: 'INTEGER',
    int_unsigned: 'INTEGER',
    bigint_unsigned: 'INTEGER',
    serial_unsigned: 'INTEGER',
    bigserial_unsigned: 'INTEGER',
    varbinary: 'BLOB',
  }

  protected readonly checksEnums = true
  protected readonly allowsLobKeys = true
  protected readonly inlineForeignKeys = true
  protected prefixesSchemas() {
    return true
  }
  protected readonly uuidExpression = '(lower(hex(randomblob(16))))'

  readonly identPatterns = [/"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]/y]

  protected finishImport(model: ImportModel, source: string) {
    // sqlite_sequence and friends belong to the database
    model.tables = model.tables.filter((t) => !t.short!.startsWith('sqlite_'))
    for (const table of model.tables)
      for (const column of table.columns.values()) {
        if (column.def && /^datetime\('now'\)$/i.test(column.def)) column.def = 'now()'
        // a UUID is stored as text; its default still tells
        if (column.def && RANDOM_ID.test(column.def)) Object.assign(column, { type: 'uuid', def: 'uuid()' })
      }
    if (source.startsWith(`-- ${this.label}`)) readNotes(model, source)
  }

  protected quote(name: string) {
    return `"${name.replaceAll('"', '""')}"`
  }

  // any column can reference any other
  protected keyTypesMatch() {
    return true
  }

  protected sized(type: string, args: string, base: string) {
    return ['datetime', 'timestamptz', 'time', 'varbinary'].includes(base) ? type : super.sized(type, args, base)
  }

  protected scalarEnumType() {
    return 'TEXT'
  }

  protected booleanValue(value: boolean) {
    return value ? '1' : '0'
  }

  // a default that calls a function needs parentheses
  protected adjustDefault(value: string) {
    return /^[A-Za-z_]\w*\(.*\)$/.test(value) ? `(${value})` : value
  }

  // AUTOINCREMENT exists only on an INTEGER PRIMARY KEY column
  protected identityColumn({ soleKey, where }: IdentityColumn, warn: Warn) {
    if (soleKey) return { suffix: ' PRIMARY KEY AUTOINCREMENT', isKey: true }
    warn('export.sqliteIdentity', { where })
    return { suffix: '' }
  }

  protected commentStatement(table: string, column: string | null, text: string) {
    const target = `${table}${column ? `.${column}` : ''}`
    return text.split('\n').map((line) => `-- ${target}: ${line}`).join('\n')
  }

  protected headerNotes(locale: Locale, foreignKeys: number) {
    return foreignKeys ? [translate(locale, 'export.sqliteForeignKeys')] : []
  }
}

/** Takes back the notes the export writes as "-- table.column: text" comments. */
function readNotes(model: ImportModel, source: string) {
  const targets = new Map<string, { note: string }>()
  for (const table of model.tables) {
    targets.set(table.name, table)
    for (const column of table.columns.values()) targets.set(`${table.name}.${column.name}`, column)
  }
  for (const line of source.split('\n')) {
    const [, name, text] = /^-- (.+?): (.*)$/.exec(line) ?? []
    const target = targets.get(name)
    if (target) target.note = target.note ? `${target.note}\n${text}` : text
  }
}
