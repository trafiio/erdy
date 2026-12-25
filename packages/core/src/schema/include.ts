// A schema split over several files with _include. The host reads the files;
// this only resolves paths and merges what it is given.
import { isMap, isScalar, isSeq, LineCounter, parseDocument, visit, YAMLMap, Pair, Scalar, type Document } from 'yaml'
import { msg, type Message } from '../messages'
import type { ReportError } from './custom-types'
import { buildSchema, type Entry } from './parse'
import type { ParseResult, SchemaError } from './model'

export interface FileError extends SchemaError {
  file: string
}
export interface ProjectResult extends Omit<ParseResult, 'errors'> {
  errors: FileError[]
  /** every file read, the entry file first */
  files: string[]
}

/** Returns the text of a file, or null when there is none. */
export type ReadFile = (path: string) => string | null

/** Settings whose entries are merged from all files; anything else at the top is a table. */
const SECTIONS = ['_types', '_partials', '_groups', '_notes']

/** target as written in the file at from, as a path from the same place as from. */
export function resolvePath(from: string, target: string): string {
  const slashed = from.replaceAll('\\', '/')
  const root = /^([A-Za-z]:)?\//.exec(slashed)?.[0] ?? ''
  const out: string[] = []
  for (const part of [...slashed.slice(root.length).split('/').slice(0, -1), ...target.split('/')]) {
    if (part === '.' || part === '') continue
    if (part === '..' && out.length && out.at(-1) !== '..') out.pop()
    else out.push(part)
  }
  return root + out.join('/')
}

export function parseFiles(entry: string, read: ReadFile): ProjectResult {
  const files: { path: string; base: number; lines: LineCounter }[] = []
  const errors: FileError[] = []
  const tables: Entry[] = []
  const sections = new Map<string, Map<string, Entry & { file: string }>>(SECTIONS.map((name) => [name, new Map()]))
  const tableFiles = new Map<string, string>()
  let project: Entry | undefined
  let fatal = false
  let size = 0

  // positions are shifted so that one offset names a file and a place in it
  const at: ReportError = (node, message) => {
    const [from, to] = (node as { range?: [number, number, number] } | null | undefined)?.range ?? [0, 0]
    const file = files.findLast((f) => f.base <= from) ?? files[0]
    errors.push({ file: file.path, from: from - file.base, to: Math.max(to, from) - file.base, line: file.lines.linePos(from - file.base).line, message })
  }
  const fail = (path: string, message: Message) => errors.push({ file: path, from: 0, to: 0, line: 1, message })

  function load(path: string, text: string, open: string[]) {
    const lines = new LineCounter()
    const doc: Document.Parsed = parseDocument(text, { lineCounter: lines, prettyErrors: false })
    const base = size
    size += text.length + 1
    files.push({ path, base, lines })
    for (const e of doc.errors) errors.push({ file: path, from: e.pos[0], to: e.pos[1], line: lines.linePos(e.pos[0]).line, message: msg('parse.yaml', { message: e.message }) })
    if (doc.errors.length) return void (fatal = true)
    visit(doc, { Node: (_, node) => void (node.range &&= [node.range[0] + base, node.range[1] + base, node.range[2] + base]) })
    const root = doc.contents as YAMLMap<any, any> | null
    if (!root) return
    if (!isMap(root)) {
      at(root, msg('parse.tableLayout'))
      return void (fatal = true)
    }
    const name = (pair: Pair<any, any>) => String(pair.key?.value ?? pair.key)

    // included files come first, so their tables lead
    for (const pair of root.items.filter((p) => name(p) === '_include')) {
      const value: unknown = pair.value
      const items: unknown[] = isSeq(value) ? value.items : [value]
      for (const item of items) {
        if (!isScalar(item) || typeof item.value !== 'string' || /^([A-Za-z]:|[\\/])/.test(item.value)) {
          at(item ?? pair.key, msg('parse.includeShape'))
          continue
        }
        const target = resolvePath(path, item.value)
        if (open.includes(target)) at(item, msg('parse.includeCycle', { path: item.value }))
        else if (!files.some((f) => f.path === target)) {
          const content = read(target)
          if (content == null) at(item, msg('parse.includeMissing', { path: item.value }))
          else load(target, content, [...open, target])
        }
      }
    }

    for (const pair of root.items) {
      const key = name(pair)
      const section = sections.get(key)
      if (key === '_include') continue
      // only the entry file names the project
      if (key === '_project') {
        if (path === files[0].path) project = { pair, doc }
      } else if (section) {
        const value: unknown = pair.value
        if (isMap(value)) {
          for (const item of value.items as Pair<any, any>[]) {
            const other = section.get(name(item))
            if (other) at(item.key, msg('parse.duplicateKey', { section: key, name: name(item), file: other.file }))
            else section.set(name(item), { pair: item, doc, file: path })
          }
        } else if (value != null && !(isScalar(value) && value.value == null)) at(value, msg('parse.sectionShape', { section: key }))
      } else if (tableFiles.has(key)) at(pair.key, msg('parse.duplicateTable', { table: key, file: tableFiles.get(key)! }))
      else {
        tableFiles.set(key, path)
        tables.push({ pair, doc })
      }
    }
  }

  // resolving the file against its own path normalizes it and keeps an absolute root
  const slashed = entry.replaceAll('\\', '/')
  const start = resolvePath(slashed, slashed.slice(slashed.lastIndexOf('/') + 1))
  const text = read(start)
  if (text == null) {
    fail(start, msg('parse.includeMissing', { path: entry }))
    return { tables: [], refs: [], groups: [], notes: [], errors, files: [], fatal: true }
  }
  load(start, text, [start])

  const merged: Entry[] = [...sections].flatMap(([key, entries]) => {
    const list = [...entries.values()]
    if (!list.length) return []
    const map = new YAMLMap()
    map.items = list.map((e) => e.pair)
    return [{ pair: new Pair(new Scalar(key), map), doc: list[0].doc }]
  })
  const problems: SchemaError[] = []
  const locate: ReportError = (node, message) => at(node, message)
  const schema = fatal
    ? { tables: [], refs: [], groups: [], notes: [] }
    : buildSchema([...merged, ...(project ? [project] : []), ...tables], problems, locate)
  return { ...schema, errors, files: files.map((f) => f.path), fatal }
}
