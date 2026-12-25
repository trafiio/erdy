import type { Warn } from '../../messages'
import type { CommonType } from '../sql/sql-types'
import { DrizzleExporter, type DrizzleType } from './drizzle-exporter'
import type { Column, Table } from './orm-exporter'

const string: DrizzleType = { fn: 'varchar', options: 'length: 255', value: 'string' }
const quoted = (value: string) => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`

export class DrizzleMysqlExporter extends DrizzleExporter {
  readonly id = 'drizzle-mysql'
  protected readonly database = 'MySQL'

  protected quoteColumn(name: string) {
    return `\`${name.replaceAll('`', '``')}\``
  }
  protected readonly module = 'mysql-core'
  protected readonly tableFn = 'mysqlTable'
  protected readonly schemaFn = 'mysqlSchema'
  protected readonly extraType = 'MySqlTableExtraConfigValue'
  protected readonly uuidDefault = '(uuid())'
  protected readonly nowDefault = 'CURRENT_TIMESTAMP'
  protected readonly unsupportedActions = ['set default'] as const

  protected readonly types: Record<CommonType, DrizzleType> = {
    int: { fn: 'int', value: 'number' },
    bigint: { fn: 'bigint', options: "mode: 'number'", value: 'number' },
    smallint: { fn: 'smallint', value: 'number' },
    serial: { fn: 'int', value: 'number', chain: '.autoincrement()' },
    bigserial: { fn: 'bigint', options: "mode: 'number'", value: 'number', chain: '.autoincrement()' },
    string,
    varchar: string,
    char: { fn: 'char', value: 'string' },
    text: { fn: 'text' },
    bool: { fn: 'boolean', value: 'boolean' },
    datetime: { fn: 'datetime' },
    timestamptz: { fn: 'timestamp' },
    date: { fn: 'date' },
    time: { fn: 'time', value: 'string' },
    decimal: { fn: 'decimal', value: 'string' },
    float: { fn: 'double', value: 'number' },
    real: { fn: 'float', value: 'number' },
    uuid: { fn: 'char', options: 'length: 36', value: 'string' },
    json: { fn: 'json' },
    jsonb: { fn: 'json' },
    blob: { fn: 'bytes', custom: 'longblob' },
  }

  protected enumColumn(column: Column, _table: Table, imports: Set<string>) {
    imports.add('mysqlEnum')
    return `mysqlEnum(${quoted(column.name)}, [${column.enum!.values.map(quoted).join(', ')}])`
  }

  protected indexLine(label: string, on: string, type: string | undefined, table: Table, warn: Warn) {
    if (type === 'hash') return `${label}.on(${on}).using('hash')`
    if (type) warn('export.indexType', { table: table.name, type, database: this.database })
    return `${label}.on(${on})`
  }
}
