import type { Column, Ref } from '../../schema/model'

/** Short type names every database converter has to translate. */
export type BaseType = 'int' | 'bigint' | 'smallint' | 'serial' | 'bigserial' | 'string' | 'varchar' | 'char' | 'text' | 'bool' |
  'datetime' | 'timestamptz' | 'date' | 'time' | 'decimal' | 'float' | 'real' | 'uuid' | 'json' | 'jsonb' | 'blob'

export const ALIAS: Record<string, string> = { integer: 'int', boolean: 'bool', timestamp: 'datetime', numeric: 'decimal', double: 'float', bytes: 'blob', binary: 'blob', str: 'string' }

/** Junction table columns lack most Column fields. */
export type SqlColumn = Pick<Column, 'name' | 'type' | 'nullable' | 'def'> &
  Partial<Pick<Column, 'base' | 'enum' | 'pk' | 'unique' | 'check' | 'note'>>

export interface End {
  table: string
  columns: string[]
}

/** A foreign key: child holds the columns, parent is referenced. */
export interface ForeignKey {
  child: End
  parent: End
  ref: Ref
}

export function splitType(type: string) {
  const m: (string | undefined)[] = /^([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?(\[\])?$/.exec(type) ?? []
  const raw = (m[1] ?? type).toLowerCase()
  return { base: ALIAS[raw] ?? raw, args: m[2]?.trim(), array: !!m[3] }
}

/** LOB types cannot be keys or indexes outside PostgreSQL. */
export const isLob = (type: string) => !type.startsWith('ENUM(') && /TEXT|CLOB|BLOB|JSON|\(MAX\)/.test(type)

export function hash(s: string) {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0
  return h.toString(36)
}
