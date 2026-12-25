import type { CommonType } from '../sql/sql-types'
import { PrismaExporter, type PrismaType } from './prisma-exporter'

export class PrismaMssqlExporter extends PrismaExporter {
  readonly id = 'prisma-mssql'
  protected readonly database = 'SQL Server'
  protected readonly provider = 'sqlserver'
  protected readonly enums = false
  protected readonly defaultSpace = 'dbo'
  protected readonly uuidDefault = 'newid()'
  protected readonly singleCascadePath = true
  protected readonly unsupportedActions = ['restrict'] as const

  protected readonly types: Record<CommonType, PrismaType> = {
    int: ['Int'],
    bigint: ['BigInt'],
    smallint: ['Int', 'SmallInt'],
    serial: ['Int'],
    bigserial: ['BigInt'],
    string: ['String', 'NVarChar(255)'],
    varchar: ['String', 'NVarChar(255)'],
    char: ['String', 'NChar'],
    text: ['String', 'NVarChar(Max)'],
    bool: ['Boolean'],
    datetime: ['DateTime', 'DateTime2'],
    timestamptz: ['DateTime', 'DateTimeOffset'],
    date: ['DateTime', 'Date'],
    time: ['DateTime', 'Time'],
    decimal: ['Decimal', 'Decimal'],
    float: ['Float'],
    real: ['Float', 'Real'],
    uuid: ['String', 'UniqueIdentifier'],
    json: ['String', 'NVarChar(Max)'],
    jsonb: ['String', 'NVarChar(Max)'],
    blob: ['Bytes'],
  }

  protected sizeArgs(args: string) {
    return args.toLowerCase() === 'max' ? 'Max' : args
  }
}
