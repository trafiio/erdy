import type { Column, Ref } from '../../schema/model'

/** Short type names every database converter has to translate. */
export type BaseType = 'int' | 'bigint' | 'smallint' | 'serial' | 'bigserial' | 'string' | 'varchar' | 'char' | 'text' | 'bool' |
  'datetime' | 'timestamptz' | 'date' | 'time' | 'decimal' | 'float' | 'real' | 'uuid' | 'json' | 'jsonb' | 'blob' |
  'tinyint' | 'tinyint_unsigned' | 'smallint_unsigned' | 'int_unsigned' | 'bigint_unsigned' | 'serial_unsigned' | 'bigserial_unsigned' | 'varbinary'

/** Types one database has and others only approximate; code generators have no name for them. */
export const VENDOR_TYPES = {
  tinyint: 'smallint', tinyint_unsigned: 'smallint', smallint_unsigned: 'int', int_unsigned: 'bigint', bigint_unsigned: 'decimal',
  serial_unsigned: 'bigserial', bigserial_unsigned: 'bigserial', varbinary: 'blob',
} as const satisfies Partial<Record<BaseType, BaseType>>
export type CommonType = Exclude<BaseType, keyof typeof VENDOR_TYPES>

/** A column whose values the database numbers. */
export const isSerial = (type: string) => /^(big)?serial(_unsigned)?$/i.test(type)
/** What a column holding the same values as a serial one is declared as. */
export const plainInteger = (type: string) => type.replace(/^(big)?serial(_unsigned)?$/i, (_, big?: string, unsigned?: string) => (big ? 'bigint' : 'int') + (unsigned?.toLowerCase() ?? ''))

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
