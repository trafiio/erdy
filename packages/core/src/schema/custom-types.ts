import { isMap, isScalar, isSeq } from 'yaml'
import { msg, type Message } from '../messages'
import { unquote } from './names'
import type { Column } from './model'

export type ReportError = (node: unknown, message: Message) => void

/** An entry of _types: an enum (values) or an alias. */
export interface TypeDef {
  name: string
  values?: string[]
  alias?: string
  node: unknown
}
export type TypeDefs = Map<string, TypeDef>

type Resolved =
  | { type: string; values?: string[]; enumName?: string; error?: undefined }
  | { error: Message }

// name, (args), []
const PARTS = /^([A-Za-z_]\w*)\s*(\([^)]*\))?(\[\])?$/

export function parseTypes(node: unknown, at: ReportError): TypeDefs {
  const defs: TypeDefs = new Map()
  if (node == null || (isScalar(node) && node.value == null)) return defs
  if (!isMap(node)) {
    at(node, msg('type.shape'))
    return defs
  }
  for (const { key, value } of node.items as { key: any; value: any }[]) {
    const name = String(key?.value ?? key)
    if (!/^[A-Za-z_]\w*$/.test(name)) at(key, msg('type.name', { name }))
    else if (isSeq(value)) {
      const values = value.items.map((i) => (isScalar(i) && i.value != null ? String(i.value) : null))
      if (!values.length || values.includes(null)) at(value, msg('type.enumValues', { name }))
      else if (new Set(values).size !== values.length) at(value, msg('type.enumDuplicate', { name }))
      else defs.set(name, { name, values: values as string[], node: value })
    } else if (isScalar(value) && typeof value.value === 'string' && PARTS.test(value.value.trim())) {
      defs.set(name, { name, alias: value.value.trim(), node: value })
    } else at(value ?? key, msg('type.kind', { name }))
  }
  return defs
}

/** Follows aliases down to the base type. */
function resolve(type: string, defs: TypeDefs, seen: string[] = []): Resolved {
  const [, name, args = '', array = ''] = PARTS.exec(type) ?? []
  const def = defs.get(name)
  if (!def) return { type }
  if (seen.includes(name)) return { error: msg('type.cycle', { name }) }
  if (args) return { error: msg('type.noArgs', { name }) }
  if (def.values) return { type: name + array, values: def.values }
  const inner = resolve(def.alias!, defs, [...seen, name])
  if (inner.error !== undefined) return inner
  if (array && inner.type.endsWith('[]')) return { error: msg('type.alreadyArray', { name }) }
  const enumName = inner.values ? { enumName: inner.enumName ?? inner.type.replace('[]', '') } : {}
  return { ...inner, ...enumName, type: inner.type + array }
}

/**
 * Sets col.custom, col.base and col.enum from _types.
 * Returns the error, if any.
 */
export function applyType(col: Pick<Column, 'type' | 'def' | 'custom' | 'base' | 'enum'>, defs: TypeDefs): Message | null {
  const name = PARTS.exec(col.type)?.[1]
  if (!name || !defs.has(name)) return null
  const found = resolve(col.type, defs)
  if (found.error !== undefined) return found.error
  col.custom = name
  col.base = found.type
  if (!found.values) return null
  col.enum = { name: found.enumName ?? found.type.replace('[]', ''), values: found.values }
  const value = col.def
  if (value == null || /^null$/i.test(value) || found.type.endsWith('[]')) return null
  return found.values.includes(unquote(value)) ? null : msg('type.defaultNotInEnum', { value, name: col.enum.name })
}
