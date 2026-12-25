// Renaming a table everywhere its name is written. Edits are made on the text,
// so comments, order and layout of the files stay as they are.
import { isMap, isScalar, isSeq, parseDocument, type Pair } from 'yaml'
import { msg, type Message } from '../messages'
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
  /** how a new name has to be written here */
  form: 'whole' | 'ref' | 'escaped-ref' | 'sql'
  /** for "sql": the range is a whole expression, rewritten for a new name */
  rewrite?: (to: string) => string
}

export interface SourceFile {
  path: string
  text: string
}

// inside a double-quoted value the quotes of a name are written \"
const NAME = '(?:\\\\?"[^"\\\\]+\\\\?"|[^\\s.<>(),:"\'\\\\\\[\\]{}]+)'
const TABLE = `(?:${NAME}\\.)?${NAME}`
// "> table.column" on a column, "(a) > table.(x)" under _refs
const COLUMN_REF = new RegExp(`(?<![^\\s'"])(?:<>|>|<|-)[ \\t]*(${TABLE})\\.(?=${NAME}(?=[\\s'",}\\]]|$))`, 'dg')
const COMPOSITE_REF = new RegExp(`\\)[ \\t]*(?:<>|>|<|-)[ \\t]*(${TABLE})\\.\\(`, 'dg')
/** a quoted default may look like a relation */
const DEFAULT_TEXT = /=[ \t]*('(?:[^']|'')*'|"(?:[^"\\]|\\.)*")/g
const RESERVED = ['_include', '_types', '_partials', '_groups', '_project', '_notes']
const PART = '[\\p{L}_][\\p{L}\\p{N}_-]*( [\\p{L}\\p{N}_-]+)*'
/** a table name, or schema.table */
const VALID = new RegExp(`^${PART}(\\.${PART})?$`, 'u')
/** the keys of a table that are not columns */
const TABLE_KEYS = ['_note', '_color', '_alias', '_records', '_indexes', '_refs', '_checks', '_use']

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
    found.push({ name: String(node.value), from, to, declares, form: 'whole' })
  }
  const within = (node: unknown, pattern: RegExp) => {
    if (!isScalar(node) || !node.range) return
    const [start, end] = node.range
    const source = text.slice(start, end).replace(DEFAULT_TEXT, (all) => '='.padEnd(all.length))
    for (const match of source.matchAll(pattern)) {
      const [from, to] = match.indices![1]!
      found.push({ name: stripQuotes(match[1].replaceAll('\\', '')), from: start + from, to: start + to, form: text[start] === '"' ? 'escaped-ref' : 'ref' })
    }
  }
  const column = (node: unknown) => within(isMap(node) ? valueOf(node, 'type') : node, COLUMN_REF)
  /** "table.column" in SQL kept as written: checks, conditions and expressions. */
  const sql = (node: unknown, table: string) => {
    if (!isScalar(node) || typeof node.value !== 'string' || !node.range) return
    const [from, to] = node.range
    const source = text.slice(from, to).replace(/\s+$/, '')
    const quote = /^["']/.exec(source)?.[0]
    const inner = quote ? source.slice(1, -1) : source
    // a YAML value in single quotes doubles the quotes of SQL strings
    const strings = quote === "'" ? "''(?:[^']|'(?!'))*''" : "'(?:''|[^'])*'"
    const name = table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const qualifier = new RegExp(`(${strings})|(?<![\\p{L}\\p{N}_$."\`])(\\\\?"${name}\\\\?"|\`${name}\`|${name})(?=\\.[\\p{L}_"\`\\\\])`, 'gu')
    const replace = (next: string) => inner.replace(qualifier, (all, string) => (string ? all : next))
    if (replace('\0') === inner) return
    found.push({
      name: table, from, to: from + source.length, form: 'sql',
      rewrite: (next) => {
        const plain = next.split('.').every((part) => /^[A-Za-z_]\w*$/.test(part))
        const written = plain ? next : next.split('.').map((part) => `"${part}"`).join('.')
        const out = replace(quote === '"' ? written.replaceAll('"', '\\"') : written)
        if (quote) return quote + out + quote
        // a plain YAML value cannot start with a quote
        return out.startsWith('"') ? `'${out.replaceAll("'", "''")}'` : out
      },
    })
  }
  const expressions = (table: string, node: unknown) => {
    for (const item of items(valueOf(node, '_checks'))) sql(item, table)
    for (const { key, value } of pairs(node)) if (!TABLE_KEYS.includes(String(key?.value ?? key))) sql(valueOf(value, 'check'), table)
    for (const index of items(valueOf(node, '_indexes'))) {
      sql(valueOf(index, 'where'), table)
      const columns = isSeq(index) ? index : (valueOf(index, 'columns') ?? valueOf(index, 'unique'))
      for (const part of isSeq(columns) ? columns.items : [columns]) if (isScalar(part) && String(part.value).includes('(')) sql(part, table)
    }
  }
  const body = (node: unknown) => {
    for (const { key, value } of pairs(node)) {
      const name = String(key?.value ?? key)
      if (name === '_refs') for (const item of items(value)) within(item, COMPOSITE_REF)
      else if (!TABLE_KEYS.includes(name)) column(value)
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
      expressions(key, pair.value)
      const alias = valueOf(pair.value, '_alias')
      if (isScalar(alias) && alias.value != null) aliases.set(String(alias.value), key)
    }
  }
  return { mentions: found, aliases }
}

/** The table named at an offset of files[at], for an editor's rename command. */
export function tableAt(files: SourceFile[], at: number, offset: number): { table: string; from: number; to: number } | null {
  const read = files.map((f) => mentions(f.text))
  const mention = read[at].mentions.find((m) => m.form !== 'sql' && m.from <= offset && offset <= m.to)
  if (!mention) return null
  const declared = new Set(read.flatMap((r) => r.mentions.filter((m) => m.declares).map((m) => m.name)))
  const table = declared.has(mention.name) ? mention.name : read.map((r) => r.aliases.get(mention.name)).find(Boolean)
  return table ? { table, from: mention.from, to: mention.to } : null
}

/** A name with spaces is quoted in a relation, and escaped inside a quoted value. */
function written(name: string, form: Exclude<Mention['form'], 'sql'>) {
  if (form === 'whole') return name
  return form === 'ref' ? quoteName(name) : quoteName(name).replaceAll('"', '\\"')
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
      .map((m) => ({ from: m.from, to: m.to, insert: m.rewrite ? m.rewrite(to) : written(to, m.form as Exclude<Mention['form'], 'sql'>) }))
      .sort((a, b) => b.from - a.from)),
  }
}

/** Applies edits given from the end of the text, as renameTable returns them */
export const applyEdits = (text: string, edits: Edit[]) =>
  edits.reduce((out, e) => out.slice(0, e.from) + e.insert + out.slice(e.to), text)
