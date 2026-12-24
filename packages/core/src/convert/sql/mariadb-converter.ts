import type { BaseType } from './sql-types'
import { MysqlConverter } from './mysql-converter'

/** Export only. MariaDB follows MySQL except for what is overridden here. */
export class MariadbConverter extends MysqlConverter {
  readonly id = 'mariadb'
  readonly label = 'MariaDB'
  // a key from another database to an unqualified table would be looked up in the wrong one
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
