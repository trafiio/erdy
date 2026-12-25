// Intermediate model: both readers produce it, writeYaml consumes it.
import type { Message, Warn } from '../../messages'
import type { Actions, RelationOp } from '../../schema/model'

export type Dialect = 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'duckdb' | 'mssql' | 'oracle'
export type SourceFormat = 'dbml' | Dialect

export interface ImportColumn {
  name: string
  type: string
  def: string | null
  pk: boolean
  unique: boolean
  nullable: boolean
  note: string
  checks: string[]
  enumType?: string
  increment?: boolean
  /** filled by writeYaml: cleaned name and inline relations */
  label?: string
  refs?: string[]
}

export interface ImportIndex {
  columns: string[]
  unique?: boolean
  name?: string
  type?: string
  where?: string
}

export interface ImportTable {
  name: string
  /** without schema, lower case */
  short?: string
  /** keyed by lower-case column name */
  columns: Map<string, ImportColumn>
  indexes: ImportIndex[]
  checks: string[]
  note: string
  color?: string
  alias?: string
  /** keyed by column name */
  records?: Record<string, unknown>[]
  label?: string
  refs?: string[]
}

export interface ImportRel extends Actions {
  op: RelationOp
  child: ImportTable
  columns: ImportColumn[]
  parent: ImportTable
  parentColumns: ImportColumn[]
}

export type ImportGroup = string[] | { tables: string[]; color?: string; note?: string }

export interface ImportModel {
  enums: Map<string, string[]>
  tables: ImportTable[]
  rels: ImportRel[]
  groups?: Record<string, ImportGroup>
  project?: { name?: string; database?: string; note?: string }
  notes?: Record<string, string>
  warnings: { warn: Warn; list: () => Message[] }
}

export interface ImportResult {
  yaml: string
  warnings: Message[]
}
