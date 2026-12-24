import { translate, type Locale, type Warn } from '../../i18n'
import type { BaseType } from './sql-types'
import { SqlConverter, type IdentityColumn } from './sql-converter'

/** Export only; also for Turso and Cloudflare D1. */
export class SqliteConverter extends SqlConverter {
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
  }

  protected readonly checksEnums = true
  protected readonly allowsLobKeys = true
  protected readonly inlineForeignKeys = true
  protected prefixesSchemas() {
    return true
  }
  protected readonly uuidExpression = '(lower(hex(randomblob(16))))'

  protected quote(name: string) {
    return `"${name.replaceAll('"', '""')}"`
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
    return `${table}${column ? `.${column}` : ''}: ${text}`.split('\n').map((line) => `-- ${line}`).join('\n')
  }

  protected headerNotes(locale: Locale, foreignKeys: number) {
    return foreignKeys ? [translate(locale, 'export.sqliteForeignKeys')] : []
  }
}
