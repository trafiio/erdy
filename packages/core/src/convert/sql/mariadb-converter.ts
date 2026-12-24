import type { BaseType } from './sql-types'
import { MysqlConverter } from './mysql-converter'

/** Export only. MariaDB follows MySQL except for what is overridden here. */
export class MariadbConverter extends MysqlConverter {
  readonly id = 'mariadb'
  readonly label = 'MariaDB'
  // a key from another database to an unqualified table would be looked up in the wrong one
  protected readonly prefixesSchemas = true

  constructor() {
    super()
    // native since 10.7
    Object.assign(this.types, { uuid: 'UUID' } satisfies Partial<Record<BaseType, string>>)
  }

  protected keyExpression(_expression: string): string | null {
    return null
  }
}
