import type { ImportModel } from '../import/model'
import type { BaseType } from './sql-types'
import { MysqlConverter } from './mysql-converter'

/** MariaDB follows MySQL except for what is overridden here. */
export class MariadbConverter extends MysqlConverter {
  readonly id = 'mariadb'
  readonly label = 'MariaDB'
  // a key from another database to an unqualified table would be looked up in the wrong one
  // the server reports a JSON column as LONGTEXT with a check
  protected finishImport(model: ImportModel, source: string) {
    super.finishImport(model, source)
    for (const table of model.tables)
      for (const column of table.columns.values()) {
        const checks = column.checks.filter((check) => !/^json_valid\(/i.test(check))
        if (checks.length < column.checks.length) Object.assign(column, { type: 'json', checks })
      }
  }

  // unique constraints and indexes over long text work as they are
  protected readonly uniqueNeedsLength = false

  protected longIndexPart(quoted: string) {
    return quoted
  }

  protected prefixesSchemas() {
    return true
  }

  constructor() {
    super()
    // native since 10.7
    Object.assign(this.types, { uuid: 'UUID' } satisfies Partial<Record<BaseType, string>>)
  }

  // JSON is LONGTEXT here, which can be indexed
  protected canIndex(_type: string) {
    return true
  }

  protected keyExpression(_expression: string): string | null {
    return null
  }
}
