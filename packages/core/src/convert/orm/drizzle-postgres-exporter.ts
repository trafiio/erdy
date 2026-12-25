import type { Warn } from '../../messages'
import type { CommonType } from '../sql/sql-types'
import { DrizzleExporter, type DrizzleType } from './drizzle-exporter'
import type { Column, Table } from './orm-exporter'

const string: DrizzleType = { fn: 'varchar', options: 'length: 255', value: 'string' }
const INDEX_TYPES = ['hash', 'gin', 'gist', 'spgist', 'brin']

export class DrizzlePostgresExporter extends DrizzleExporter {
  protected readonly partialIndexes = true
  readonly id = 'drizzle-postgres'
  protected readonly database = 'PostgreSQL'
  protected readonly module = 'pg-core'
  protected readonly tableFn = 'pgTable'
  protected readonly schemaFn = 'pgSchema'
  protected readonly extraType = 'PgTableExtraConfigValue'
  protected readonly lists = true
  protected readonly uuidDefault = 'gen_random_uuid()'
  protected readonly nowDefault = 'now()'

  protected readonly types: Record<CommonType, DrizzleType> = {
    int: { fn: 'integer', value: 'number' },
    bigint: { fn: 'bigint', options: "mode: 'number'", value: 'number' },
    smallint: { fn: 'smallint', value: 'number' },
    serial: { fn: 'serial', value: 'number' },
    bigserial: { fn: 'bigserial', options: "mode: 'number'", value: 'number' },
    string,
    varchar: string,
    char: { fn: 'char', value: 'string' },
    text: { fn: 'text', value: 'string' },
    bool: { fn: 'boolean', value: 'boolean' },
    datetime: { fn: 'timestamp' },
    timestamptz: { fn: 'timestamp', options: 'withTimezone: true' },
    date: { fn: 'date', value: 'string' },
    time: { fn: 'time', value: 'string' },
    decimal: { fn: 'numeric', value: 'string' },
    float: { fn: 'doublePrecision', value: 'number' },
    real: { fn: 'real', value: 'number' },
    uuid: { fn: 'uuid', value: 'string' },
    json: { fn: 'json' },
    jsonb: { fn: 'jsonb' },
    blob: { fn: 'bytes', custom: 'bytea' },
  }

  // json has no operators an index could use; jsonb does
  protected unindexable(column: { kind: string }) {
    return column.kind === 'json'
  }

  protected lobKeys() {
    return true
  }

  protected enumColumn(column: Column, _table: Table, imports: Set<string>, declare: Parameters<DrizzleExporter['enumColumn']>[3]) {
    const { name, values } = column.enum!
    const list = values.map((v) => `'${v.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`).join(', ')
    const id = declare(`${name}_enum`, (id) => (imports.add('pgEnum'), `export const ${id} = pgEnum('${name}', [${list}])`))
    return `${id}('${column.name.replaceAll("'", "\\'")}')`
  }

  protected indexLine(label: string, on: string, type: string | undefined, table: Table, warn: Warn) {
    if (type && !INDEX_TYPES.includes(type)) warn('export.indexType', { table: table.name, type, database: this.database })
    else if (type) return `${label}.using('${type}', ${on})`
    return `${label}.on(${on})`
  }
}
