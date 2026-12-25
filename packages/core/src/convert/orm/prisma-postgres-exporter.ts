import type { CommonType } from '../sql/sql-types'
import { PrismaExporter, type PrismaType } from './prisma-exporter'
import type { Column } from './orm-exporter'

export class PrismaPostgresExporter extends PrismaExporter {
  readonly id = 'prisma-postgres'
  protected readonly database = 'PostgreSQL'
  protected readonly provider = 'postgresql'
  protected readonly lists = true
  protected readonly defaultSpace = 'public'
  protected readonly uuidDefault = 'gen_random_uuid()'
  protected readonly indexTypes = { hash: 'Hash', gin: 'Gin', gist: 'Gist', spgist: 'SpGist', brin: 'Brin' }

  protected readonly types: Record<CommonType, PrismaType> = {
    int: ['Int'],
    bigint: ['BigInt'],
    smallint: ['Int', 'SmallInt'],
    serial: ['Int'],
    bigserial: ['BigInt'],
    string: ['String', 'VarChar(255)'],
    varchar: ['String', 'VarChar(255)'],
    char: ['String', 'Char'],
    text: ['String'],
    bool: ['Boolean'],
    datetime: ['DateTime', 'Timestamp(6)'],
    timestamptz: ['DateTime', 'Timestamptz(6)'],
    date: ['DateTime', 'Date'],
    time: ['DateTime', 'Time(6)'],
    decimal: ['Decimal', 'Decimal'],
    float: ['Float'],
    real: ['Float', 'Real'],
    uuid: ['String', 'Uuid'],
    json: ['Json', 'Json'],
    jsonb: ['Json'],
    blob: ['Bytes'],
  }

  // the other types need an operator class, which the schema does not name
  protected supportsIndex(type: string, columns: Column[]) {
    if (type === 'gin') return columns.every((c) => c.array || c.kind === 'jsonb')
    return type !== 'gist' && type !== 'spgist'
  }

  protected lobKeys() {
    return true
  }
}
