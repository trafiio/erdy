import type { Warn } from '../../i18n'
import type { EnumInfo } from '../../schema/model'
import type { BaseType, SqlColumn } from './sql-types'
import { SqlConverter, type IndexSpec } from './sql-converter'

export class PostgresConverter extends SqlConverter {
  protected readonly partialIndexes = true
  readonly id = 'postgres'
  readonly label = 'PostgreSQL'
  protected readonly enumClashesWithTable = true

  protected readonly types: Record<BaseType, string> = {
    int: 'INTEGER',
    bigint: 'BIGINT',
    smallint: 'SMALLINT',
    serial: 'SERIAL',
    bigserial: 'BIGSERIAL',
    string: 'VARCHAR(255)',
    varchar: 'VARCHAR',
    char: 'CHAR',
    text: 'TEXT',
    bool: 'BOOLEAN',
    datetime: 'TIMESTAMP',
    timestamptz: 'TIMESTAMPTZ',
    date: 'DATE',
    time: 'TIME',
    decimal: 'DECIMAL',
    float: 'DOUBLE PRECISION',
    real: 'REAL',
    uuid: 'UUID',
    json: 'JSON',
    jsonb: 'JSONB',
    blob: 'BYTEA',
  }

  protected readonly supportsArrays = true
  protected readonly createsEnumTypes = true
  protected readonly allowsLobKeys = true
  protected readonly indexTypes = ['hash', 'gin', 'gist', 'spgist', 'brin']

  protected keyExpression(expression: string) {
    return `(${expression})`
  }

  protected indexStatement(index: IndexSpec, warn: Warn) {
    // only btree can enforce uniqueness
    if (!index.type || index.unique) return super.indexStatement(index, warn)
    return `CREATE INDEX ${index.name} ON ${index.table} USING ${index.type} (${index.columns});`
  }

  // explicit values leave the sequence behind
  protected aroundInserts(inserts: string[], table: string, identity: string[]) {
    const name = table.split('.').map((part) => this.quote(part)).join('.')
    return [...inserts, ...identity.map((c) =>
      `SELECT setval(pg_get_serial_sequence(${this.literal(name)}, ${this.literal(c)}), (SELECT MAX(${this.quote(c)}) FROM ${name}));`)]
  }

  protected quote(name: string) {
    return `"${name.replaceAll('"', '""')}"`
  }

  protected scalarEnumType(_values: string[], name: string) {
    return this.quote(name)
  }

  protected enumType(col: SqlColumn & { enum: EnumInfo }) {
    const type = this.quote(col.enum.name)
    return (col.base ?? '').endsWith('[]') ? `${type}[]` : type
  }
}
