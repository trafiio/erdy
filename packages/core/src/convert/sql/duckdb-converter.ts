import type { ForeignKeyProblem } from './sql-converter'
import type { Warn } from '../../messages'
import type { EnumInfo } from '../../schema/model'
import { isKey, type LoweredTable } from '../relational'
import type { ImportModel } from '../import/model'
import { splitType, type BaseType, type ForeignKey, type SqlColumn } from './sql-types'
import { SqlConverter, type IdentityColumn } from './sql-converter'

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
    tinyint: 'TINYINT',
    tinyint_unsigned: 'UTINYINT',
    smallint_unsigned: 'USMALLINT',
    int_unsigned: 'UINTEGER',
    bigint_unsigned: 'UBIGINT',
    serial_unsigned: 'UINTEGER',
    bigserial_unsigned: 'UBIGINT',
    varbinary: 'BLOB',
  }

  protected readonly supportsArrays = true
  protected readonly createsEnumTypes = true
  protected readonly allowsLobKeys = true
  protected readonly inlineForeignKeys = true
  // a foreign key cannot reach into another schema
  protected prefixesSchemas() {
    return true
  }

  protected finishImport(model: ImportModel) {
    const declared = [...model.enums]
    const copies = new Set<string>()
    for (const table of model.tables)
      for (const column of table.columns.values()) {
        const nested = /^(struct|map|union)\b/i.exec(column.type)?.[0]
        if (nested) {
          model.warnings.warn('import.typeRewritten', { from: nested, to: 'json' })
          column.type = 'json'
        }
        // EXPORT DATABASE repeats the values of a named enum in every column
        if (!column.enumType) continue
        const values = model.enums.get(column.enumType)!.join('\0')
        const [name] = declared.find(([id, list]) => id !== column.enumType && list.join('\0') === values) ?? []
        if (name && column.enumType === `${table.short}_${column.name}`) {
          copies.add(column.enumType)
          column.enumType = name
        }
      }
    for (const copy of copies) model.enums.delete(copy)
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

  // rejectsForeignKey compares the types
  protected keyTypesMatch() {
    return true
  }

  protected sized(type: string, args: string, base: string) {
    return ['datetime', 'timestamptz', 'time', 'varbinary'].includes(base) ? type : super.sized(type, args, base)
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

  protected rejectsForeignKey({ child, parent }: ForeignKey, tables: Map<string, LoweredTable>, cycle: boolean): ForeignKeyProblem | null {
    if (cycle) return 'export.fkCycle'
    const target = tables.get(parent.table)!
    if (!isKey(target, parent.columns)) return 'export.fkNoKey'
    const type = (table: LoweredTable, column: string) => {
      const found = table.columns.find((c) => c.name === column)!
      const { base, args } = splitType(found.base ?? found.type)
      // decimals of another precision are another type
      return found.enum?.name ?? `${this.types[base as BaseType] ?? found.type}${base === 'decimal' ? args : ''}`
    }
    return child.columns.every((c, i) => type(tables.get(child.table)!, c) === type(target, parent.columns[i])) ? null : 'export.fkType'
  }
}
