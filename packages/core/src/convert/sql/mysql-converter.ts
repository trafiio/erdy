import type { Warn } from '../../i18n'
import { splitName } from '../../schema/names'
import type { ImportIndex } from '../import/model'
import { isLob, type BaseType, type ForeignKey } from './sql-types'
import { SqlConverter, type IndexSpec } from './sql-converter'

export class MysqlConverter extends SqlConverter {
  readonly id: string = 'mysql'
  readonly label: string = 'MySQL'

  protected readonly types: Record<BaseType, string> = {
    int: 'INT',
    bigint: 'BIGINT',
    smallint: 'SMALLINT',
    serial: 'INT AUTO_INCREMENT',
    bigserial: 'BIGINT AUTO_INCREMENT',
    string: 'VARCHAR(255)',
    varchar: 'VARCHAR',
    char: 'CHAR',
    text: 'TEXT',
    bool: 'BOOLEAN',
    datetime: 'DATETIME',
    timestamptz: 'TIMESTAMP',
    date: 'DATE',
    time: 'TIME',
    decimal: 'DECIMAL',
    float: 'DOUBLE',
    real: 'FLOAT',
    uuid: 'CHAR(36)',
    json: 'JSON',
    jsonb: 'JSON',
    blob: 'LONGBLOB',
  }

  readonly lineComment = /(--|#)[^\n]*/y
  readonly stringPattern = /[Nn]?'(?:\\[\s\S]|''|[^'\\])*'/y
  protected readonly uuidExpression = '(UUID())'
  protected readonly indexTypes = ['hash', 'fulltext', 'spatial']

  // MySQL looks for an unqualified table in the database of the table that refers to it
  protected prefixesSchemas(fks: ForeignKey[], warn: Warn) {
    const lost = fks.find(({ child, parent }) => splitName(child.table)[0] && !splitName(parent.table)[0])
    if (lost) warn('export.mysqlCrossSchema', { where: `${lost.child.table}(${lost.child.columns.join(', ')})`, target: lost.parent.table })
    return !!lost
  }

  protected canIndex(type: string) {
    return type !== 'JSON'
  }

  // a functional key part needs its own parentheses
  protected keyExpression(expression: string): string | null {
    return `(${expression})`
  }

  protected indexStatement(index: IndexSpec, warn: Warn) {
    const { name, table, columns, type } = index
    if (type === 'fulltext' || type === 'spatial') return `CREATE ${type.toUpperCase()} INDEX ${name} ON ${table} (${columns});`
    const plain = super.indexStatement(index, warn)
    return type ? plain.replace(/;$/, ` USING ${type.toUpperCase()};`) : plain
  }

  unescapeString(value: string) {
    return value.replace(/\\([\s\S])/g, (_, c: string) => ({ n: '\n', t: '\t' } as Record<string, string>)[c] ?? c)
  }

  // MySQL adds an index named after each foreign key
  isImplicitIndex(index: ImportIndex, foreignKey?: string) {
    return !!index.name && index.name === foreignKey && !index.unique
  }

  protected quote(name: string) {
    return `\`${name.replaceAll('`', '``')}\``
  }

  protected literal(value: string) {
    return super.literal(value.replaceAll('\\', '\\\\'))
  }

  protected scalarEnumType(values: string[]) {
    return `ENUM(${values.map((v) => this.literal(v)).join(', ')})`
  }

  protected adjustDefault(value: string, type: string) {
    // LOB defaults must be expressions
    const out = isLob(type) && value !== 'NULL' && !value.startsWith('(') ? `(${value})` : value
    return out === 'CURRENT_TIMESTAMP' && type === 'DATE' ? '(CURRENT_DATE)' : out
  }

  protected referentialAction(_event: 'DELETE' | 'UPDATE', action: string, warn: Warn, where: string) {
    if (action !== 'SET DEFAULT') return action
    warn('export.mysqlSetDefault', { where, database: this.label })
    return null
  }

  protected columnCommentClause(text: string) {
    return ` COMMENT ${this.literal(text)}`
  }

  protected tableCommentClause(text: string) {
    return ` COMMENT=${this.literal(text)}`
  }
}
