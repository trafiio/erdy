import { isLob, type CommonType } from '../sql/sql-types'
import { PrismaExporter, type PrismaType } from './prisma-exporter'
import type { Column } from './orm-exporter'

export class PrismaMysqlExporter extends PrismaExporter {
  readonly id = 'prisma-mysql'
  protected readonly database = 'MySQL'
  protected readonly provider = 'mysql'
  protected readonly uuidDefault = '(uuid())'
  protected readonly indexTypes = { fulltext: 'fulltext' }
  protected readonly unsupportedActions = ['set default'] as const

  protected readonly types: Record<CommonType, PrismaType> = {
    int: ['Int'],
    bigint: ['BigInt'],
    smallint: ['Int', 'SmallInt'],
    serial: ['Int'],
    bigserial: ['BigInt'],
    string: ['String', 'VarChar(255)'],
    varchar: ['String', 'VarChar(255)'],
    char: ['String', 'Char'],
    text: ['String', 'Text'],
    bool: ['Boolean'],
    datetime: ['DateTime', 'DateTime(0)'],
    timestamptz: ['DateTime', 'Timestamp(0)'],
    date: ['DateTime', 'Date'],
    time: ['DateTime', 'Time(0)'],
    decimal: ['Decimal', 'Decimal'],
    float: ['Float'],
    real: ['Float', 'Float'],
    uuid: ['String', 'Char(36)'],
    json: ['Json'],
    jsonb: ['Json'],
    blob: ['Bytes', 'LongBlob'],
  }

  // MySQL takes a default on a long type only as an expression
  protected textDefault(value: string, column: Column) {
    if (!isLob(column.kind.toUpperCase())) return super.textDefault(value, column)
    return super.expression(`('${value.replaceAll('\\', '\\\\').replaceAll("'", "''")}')`, column)
  }
}
