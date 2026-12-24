import type { MessageKey, Warn } from '../../i18n'
import type { EnumInfo } from '../../schema/model'
import { isKey, type LoweredTable } from '../relational'
import { splitType, type BaseType, type ForeignKey, type SqlColumn } from './sql-types'
import { SqlConverter, type IdentityColumn } from './sql-converter'

/** Export only. */
export class DuckdbConverter extends SqlConverter {
  readonly id = 'duckdb'
  readonly label = 'DuckDB'

  protected readonly types: Record<BaseType, string> = {
    int: 'INTEGER',
    bigint: 'BIGINT',
    smallint: 'SMALLINT',
    serial: 'INTEGER',
    bigserial: 'BIGINT',
    string: 'VARCHAR',
    varchar: 'VARCHAR',
    char: 'CHAR',
    text: 'TEXT',
    bool: 'BOOLEAN',
    datetime: 'TIMESTAMP',
    timestamptz: 'TIMESTAMPTZ',
    date: 'DATE',
    time: 'TIME',
    decimal: 'DECIMAL',
    float: 'DOUBLE',
    real: 'REAL',
    uuid: 'UUID',
    json: 'JSON',
    jsonb: 'JSON',
    blob: 'BLOB',
  }

  protected readonly supportsArrays = true
  protected readonly createsEnumTypes = true
  protected readonly allowsLobKeys = true
  protected readonly inlineForeignKeys = true
  // a foreign key cannot reach into another schema
  protected prefixesSchemas() {
    return true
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

  protected keyExpression(expression: string) {
    return `(${expression})`
  }

  protected canIndex(type: string) {
    return !type.endsWith('[]')
  }

  protected arrayLiteral(values: string[]) {
    return `[${values.join(', ')}]`
  }

  // a sequence cannot be moved later, so it starts after the sample rows
  protected identityColumn({ name, next }: IdentityColumn) {
    const sequence = this.quote(name)
    return { suffix: ` DEFAULT nextval(${this.literal(sequence)})`, setup: `CREATE SEQUENCE ${sequence}${next > 1 ? ` START ${next}` : ''};` }
  }

  protected referentialAction(event: 'DELETE' | 'UPDATE', action: string, warn: Warn, where: string) {
    if (action === 'RESTRICT' || action === 'NO ACTION') return action
    warn('export.noAction', { where, database: this.label, event, action })
    return null
  }

  protected rejectsForeignKey({ child, parent }: ForeignKey, tables: Map<string, LoweredTable>, cycle: boolean): MessageKey | null {
    if (cycle) return 'export.fkCycle'
    const target = tables.get(parent.table)!
    if (!isKey(target, parent.columns)) return 'export.fkNoKey'
    const type = (table: LoweredTable, column: string) => {
      const found = table.columns.find((c) => c.name === column)!
      return found.enum?.name ?? this.types[splitType(found.base ?? found.type).base as BaseType] ?? found.type
    }
    return child.columns.every((c, i) => type(tables.get(child.table)!, c) === type(target, parent.columns[i])) ? null : 'export.fkType'
  }
}
