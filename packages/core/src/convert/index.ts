import { DEFAULT_LOCALE, type Locale } from '../i18n'
import type { Schema } from '../schema/model'
import type { Converter, Exporter, ExportResult } from './converter'
import { DbmlConverter } from './dbml/dbml-converter'
import { DuckdbConverter } from './sql/duckdb-converter'
import { MariadbConverter } from './sql/mariadb-converter'
import { SqliteConverter } from './sql/sqlite-converter'
import type { Dialect, ImportResult, SourceFormat } from './import/model'
import { DrizzleMysqlExporter } from './orm/drizzle-mysql-exporter'
import { DrizzlePostgresExporter } from './orm/drizzle-postgres-exporter'
import { PrismaMssqlExporter } from './orm/prisma-mssql-exporter'
import { PrismaMysqlExporter } from './orm/prisma-mysql-exporter'
import { PrismaPostgresExporter } from './orm/prisma-postgres-exporter'
import { MssqlConverter } from './sql/mssql-converter'
import { MysqlConverter } from './sql/mysql-converter'
import { OracleConverter } from './sql/oracle-converter'
import { PostgresConverter } from './sql/postgres-converter'

export { normalizeType } from './import/normalize-type'
export type { Dialect, ImportResult, SourceFormat }
export type OrmFormat = keyof typeof orms
export type ExportFormat = SourceFormat | OrmFormat

const sql = {
  postgres: new PostgresConverter(), mysql: new MysqlConverter(), mariadb: new MariadbConverter(), sqlite: new SqliteConverter(),
  duckdb: new DuckdbConverter(), oracle: new OracleConverter(), mssql: new MssqlConverter(),
}
const converters: Record<SourceFormat, Converter> = { ...sql, dbml: new DbmlConverter() }
const orms = {
  'prisma-postgres': new PrismaPostgresExporter(), 'prisma-mysql': new PrismaMysqlExporter(), 'prisma-mssql': new PrismaMssqlExporter(),
  'drizzle-postgres': new DrizzlePostgresExporter(), 'drizzle-mysql': new DrizzleMysqlExporter(),
}
const exporters: Record<ExportFormat, Exporter> = { ...converters, ...orms }

const labels = <K extends ExportFormat>(ids: K[]) => Object.fromEntries(ids.map((id) => [id, exporters[id].label])) as Record<K, string>

export const DIALECTS = labels<Dialect>(['postgres', 'mysql', 'mariadb', 'sqlite', 'duckdb', 'oracle', 'mssql'])
/** In the order the import and export dialogs list them. */
export const FORMATS = labels<SourceFormat>(['dbml', 'postgres', 'mysql', 'mariadb', 'sqlite', 'duckdb', 'mssql', 'oracle'])
/** The export formats by kind, in the order to list them. */
export const FORMAT_GROUPS: Record<'sql' | 'orm' | 'other', ExportFormat[]> = {
  sql: ['postgres', 'mysql', 'mariadb', 'sqlite', 'duckdb', 'oracle', 'mssql'],
  orm: Object.keys(orms) as OrmFormat[],
  other: ['dbml'],
}
export const EXPORT_FORMATS = labels<ExportFormat>(Object.values(FORMAT_GROUPS).flat())
export const isExportFormat = (value: string): value is ExportFormat => Object.hasOwn(EXPORT_FORMATS, value)

export const exportSchema = (schema: Schema, format: ExportFormat, locale: Locale): ExportResult => exporters[format].export(schema, locale)

export const importSchema = (source: string, format: SourceFormat, locale: Locale = DEFAULT_LOCALE): Promise<ImportResult> =>
  converters[format].import(source, locale)

export const toSql = (schema: Schema, dialect: Dialect, locale: Locale = DEFAULT_LOCALE) => sql[dialect].toSql(schema, locale)
