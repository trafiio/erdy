import type { Warn } from '../../messages'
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
    tinyint: 'SMALLINT',
    tinyint_unsigned: 'SMALLINT',
    smallint_unsigned: 'INTEGER',
    int_unsigned: 'BIGINT',
    bigint_unsigned: 'DECIMAL(20,0)',
    serial_unsigned: 'BIGSERIAL',
    bigserial_unsigned: 'BIGSERIAL',
    varbinary: 'BYTEA',
  }

  protected readonly supportsArrays = true
  protected readonly createsEnumTypes = true
  protected readonly allowsLobKeys = true
  protected readonly indexTypes = ['hash', 'gin', 'gist', 'spgist', 'brin']

  // bytea takes no length
  protected sized(type: string, args: string, base: string) {
    return base === 'varbinary' ? type : super.sized(type, args, base)
  }

  // json has no operators an index could use; jsonb does
  protected canIndex(type: string) {
    return type !== 'JSON'
  }

  // types of one family compare with each other
  protected keyTypesMatch(child: string, parent: string) {
    const family = (type: string) => (/^(SMALLINT|INTEGER|BIGINT|SERIAL|BIGSERIAL)$/.test(type) ? 'integer'
      : /^(VARCHAR|TEXT)\b/.test(type) ? 'string' : /^DECIMAL/.test(type) ? 'decimal' : /^(REAL|DOUBLE)/.test(type) ? 'float' : type.replace(/\(.*\)/, ''))
    return family(child) === family(parent) || (family(child) === 'integer' && family(parent) === 'decimal')
  }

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
