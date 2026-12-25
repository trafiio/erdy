// Renaming a table everywhere its name is written. Edits are made on the text,
// so comments, order and layout of the files stay as they are.
import { isMap, isScalar, isSeq, parseDocument, type Pair } from 'yaml'
import { msg, type Message } from '../i18n'
import { quoteName, stripQuotes } from './names'

export interface Edit {
  from: number
  to: number
  insert: string
}

/** A place where a table is named, by its name or its alias. */
export interface Mention {
  name: string
  from: number
  to: number
  /** the key that declares the table */
  declares?: boolean
}

export interface SourceFile {
  path: string
  text: string
}

const NAME = '(?:"[^"]+"|[^\\s.<>(),:"\'\\[\\]{}]+)'
const TABLE = `(?:${NAME}\\.)?${NAME}`
// "> table.column" on a column, "(a) > table.(x)" under _refs
const COLUMN_REF = new RegExp(`(?<![^\\s'"])(?:<>|>|<|-)[ \\t]*(${TABLE})\\.(?=${NAME}(?=[\\s'",}\\]]|$))`, 'dg')
const COMPOSITE_REF = new RegExp(`\\)[ \\t]*(?:<>|>|<|-)[ \\t]*(${TABLE})\\.\\(`, 'dg')
/** a quoted default may look like a relation */
const DEFAULT_TEXT = /=[ \t]*('(?:[^']|'')*'|"(?:[^"\\]|\\.)*")/g
const RESERVED = ['_include', '_types', '_partials', '_groups', '_project', '_notes']
const VALID = /^[\p{L}_][\p{L}\p{N}_]*( [\p{L}\p{N}_]+)*(\.[\p{L}_][\p{L}\p{N}_]*( [\p{L}\p{N}_]+)*)?$/u

type AnyPair = Pair<any, any>
const keyOf = (pair: AnyPair): string => String(pair.key?.value ?? pair.key)
const pairs = (node: unknown): AnyPair[] => (isMap(node) ? (node.items as AnyPair[]) : [])
const valueOf = (node: unknown, key: string) => pairs(node).find((p) => keyOf(p) === key)?.value
const items = (node: unknown): unknown[] => (isSeq(node) ? node.items : [])

/** Every table name written in one file, and the aliases it declares. */
export function mentions(text: string): { mentions: Mention[]; aliases: Map<string, string> } {
  const found: Mention[] = []
  const aliases = new Map<string, string>()
  const root = parseDocument(text, { prettyErrors: false }).contents

  /** A scalar that is a table name as a whole: a key, or an entry of a group. */
  const whole = (node: unknown, declares?: boolean) => {
    if (!isScalar(node) || node.value == null || !node.range) return
    let [from, to] = node.range
    if (/["']/.test(text[from])) [from, to] = [from + 1, to - 1]
    found.push({ name: String(node.value), from, to, declares })
  }
  const within = (node: unknown, pattern: RegExp) => {
    if (!isScalar(node) || !node.range) return
    const [start, end] = node.range
    const source = text.slice(start, end).replace(DEFAULT_TEXT, (all) => '='.padEnd(all.length))
    for (const match of source.matchAll(pattern)) {
      const [from, to] = match.indices![1]!
      found.push({ name: stripQuotes(match[1]), from: start + from, to: start + to })
    }
  }
  const column = (node: unknown) => within(isMap(node) ? valueOf(node, 'type') : node, COLUMN_REF)
  const body = (node: unknown) => {
    for (const { key, value } of pairs(node)) {
      const name = String(key?.value ?? key)
      if (name === '_refs') for (const item of items(value)) within(item, COMPOSITE_REF)
      else if (!name.startsWith('_')) column(value)
    }
  }

  for (const pair of pairs(root)) {
    const key = keyOf(pair)
    if (key === '_partials') for (const partial of pairs(pair.value)) body(partial.value)
    else if (key === '_groups')
      for (const group of pairs(pair.value)) for (const item of items(isMap(group.value) ? valueOf(group.value, 'tables') : group.value)) whole(item)
    else if (!RESERVED.includes(key)) {
      whole(pair.key, true)
      body(pair.value)
      const alias = valueOf(pair.value, '_alias')
      if (isScalar(alias) && alias.value != null) aliases.set(String(alias.value), key)
    }
  }
  return { mentions: found, aliases }
}

/** The table named at an offset of files[at], for an editor's rename command. */
export function tableAt(files: SourceFile[], at: number, offset: number): { table: string; from: number; to: number } | null {
  const read = files.map((f) => mentions(f.text))
  const mention = read[at].mentions.find((m) => m.from <= offset && offset <= m.to)
  if (!mention) return null
  const declared = new Set(read.flatMap((r) => r.mentions.filter((m) => m.declares).map((m) => m.name)))
  const table = declared.has(mention.name) ? mention.name : read.map((r) => r.aliases.get(mention.name)).find(Boolean)
  return table ? { table, from: mention.from, to: mention.to } : null
}

export type Renamed = { error: Message } | { edits: Edit[][] }

/**
 * The edits that rename a table, one list for each file, each from the end of
 * its file. Aliases keep their names, so relations written with one stay.
 */
export function renameTable(files: SourceFile[], from: string, to: string): Renamed {
  const read = files.map((f) => mentions(f.text))
  const declared = new Set(read.flatMap((r) => r.mentions.filter((m) => m.declares).map((m) => m.name)))
  if (!declared.has(from)) return { error: msg('rename.noTable', { table: from }) }
  if (from === to) return { edits: files.map(() => []) }
  if (!VALID.test(to) || RESERVED.includes(to) || /^(null|true|false)$/i.test(to)) return { error: msg('rename.invalid', { name: to }) }
  if (declared.has(to) || read.some((r) => r.aliases.has(to))) return { error: msg('rename.taken', { name: to }) }
  return {
    edits: read.map((r) => r.mentions
      .filter((m) => m.name === from)
      .map((m) => ({ from: m.from, to: m.to, insert: m.declares ? to : quoteName(to) }))
      .sort((a, b) => b.from - a.from)),
  }
}

/** Applies edits given from the end of the text, as renameTable returns them */
export const applyEdits = (text: string, edits: Edit[]) =>
  edits.reduce((out, e) => out.slice(0, e.from) + e.insert + out.slice(e.to), text)
