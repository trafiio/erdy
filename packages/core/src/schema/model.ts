import type { Message } from '../messages'
// Diagram model built from YAML; drawing and export read from it.

/** many-to-one, one-to-many, one-to-one, many-to-many */
export type RelationOp = '>' | '<' | '-' | '<>'

export type ReferentialAction = 'cascade' | 'restrict' | 'set null' | 'set default' | 'no action'

export interface Actions {
  onDelete?: ReferentialAction
  onUpdate?: ReferentialAction
}

/** A relation written on the column: "> users.id". */
export interface ColumnRef extends Actions {
  op: RelationOp
  table: string
  column: string
}

export interface EnumInfo {
  name: string
  values: string[]
}

export interface Column {
  name: string
  type: string
  nullable: boolean
  pk: boolean
  unique: boolean
  def: string | null
  refs: ColumnRef[]
  /** words that were not understood */
  unknown: string[]
  /** delete:/update: written without a relation. */
  orphanActions?: boolean
  note?: string
  check?: string
  /** custom type used, and its base type */
  custom?: string
  base?: string
  enum?: EnumInfo
  /** holds a foreign key */
  fk?: boolean
}

export interface Index {
  columns: string[]
  unique: boolean
  name?: string
  /** btree, hash, gin... */
  type?: string
  /** condition of a partial index, SQL */
  where?: string
}

export type RecordRow = Record<string, unknown>

export interface Project {
  name: string
  database: string
  note: string
}

export interface StickyNote {
  name: string
  text: string
}

export interface Table {
  name: string
  columns: Column[]
  indexes: Index[]
  checks: string[]
  note: string
  color: string
  alias?: string
  /** sample rows, column name to value */
  records?: RecordRow[]
}

export interface RefEnd {
  table: string
  columns: string[]
  /** first column, where the line attaches */
  column: string
}

export interface Ref extends Actions {
  id: string
  op: RelationOp
  from: RefEnd
  to: RefEnd
}

export interface Group {
  name: string
  tables: string[]
  color: string
  note: string
}

export interface Schema {
  tables: Table[]
  refs: Ref[]
  groups: Group[]
  notes: StickyNote[]
  project?: Project
}

export interface SchemaError {
  from: number
  to: number
  line: number
  message: Message
}

export interface ParseResult extends Schema {
  errors: SchemaError[]
  /** invalid YAML, no diagram could be built */
  fatal: boolean
}
