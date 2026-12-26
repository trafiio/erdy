import { parseArgs } from 'node:util'
import { EXPORT_FORMATS, FORMATS, exportSchema, importSchema, isExportFormat, type ExportFormat } from '@erdy/core/convert'
import { CodedError, type Message } from '@erdy/core/messages'
import { checkRelations } from '@erdy/core/schema/check'
import { diffSchemas, type Change } from '@erdy/core/schema/diff'
import { parseFiles, type ProjectResult } from '@erdy/core/schema/include'
import { applyEdits, renameTable } from '@erdy/core/schema/rename'
import { version } from '../package.json'
import { resolveLocale, translator, type Translate } from './i18n'

/** Everything the commands touch outside themselves. */
export interface Io {
  /** null when the file cannot be read */
  read: (path: string) => string | null
  write: (path: string, text: string) => void
  out: (text: string) => void
  err: (text: string) => void
  /** preferred languages of the system */
  languages: string[]
}

export const EXIT = { ok: 0, invalid: 1, usage: 2 } as const

const OPTIONS = {
  format: { type: 'string', short: 'f' },
  output: { type: 'string', short: 'o' },
  table: { type: 'string', short: 't' },
  to: { type: 'string' },
  lang: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const

type SourceFormat = keyof typeof FORMATS
const isSourceFormat = (value: string): value is SourceFormat => Object.hasOwn(FORMATS, value)

const parse = (argv: string[]) => parseArgs({ args: argv, options: OPTIONS, allowPositionals: true })

export async function run(argv: string[], io: Io): Promise<number> {
  let args: ReturnType<typeof parse>
  try {
    args = parse(argv)
  } catch (e) {
    io.err((e as Error).message)
    return EXIT.usage
  }
  const { values, positionals: [command, file, ...rest] } = args
  const locale = resolveLocale(values.lang ?? null, io.languages)
  const t = translator(locale)
  const formats = Object.keys(EXPORT_FORMATS).join(', ')
  const sources = Object.keys(FORMATS).join(', ')

  if (values.version) {
    io.out(version)
    return EXIT.ok
  }
  if (values.help || !command) {
    io.out(t('cli.usage', { formats, sources }))
    return values.help ? EXIT.ok : EXIT.usage
  }
  const usage = (message: string) => {
    io.err(message)
    return EXIT.usage
  }
  if (command !== 'check' && command !== 'export' && command !== 'import' && command !== 'diff' && command !== 'rename') return usage(t('cli.unknownCommand', { command }))
  if (command === 'diff') {
    if (!file || rest.length !== 1) return usage(t('cli.needsTwoFiles'))
    const schemas: ProjectResult[] = []
    for (const path of [file, rest[0]]) {
      if (io.read(path) == null) return usage(t('cli.cannotRead', { path }))
      schemas.push(parseFiles(path, io.read))
    }
    const broken = schemas.find((schema) => schema.errors.length)
    if (broken) return report(broken, t, io)
    const changes = diffSchemas(schemas[0], schemas[1])
    if (!changes.length) io.out(t('cli.noChanges'))
    for (const change of changes) io.out(describe(change, t))
    return EXIT.ok
  }
  if (command === 'rename') {
    const { table: from, to } = values
    if (!file || rest.length || !from || !to) return usage(t('cli.needsRename'))
    if (io.read(file) == null) return usage(t('cli.cannotRead', { path: file }))
    const schema = parseFiles(file, io.read)
    if (schema.errors.length) return report(schema, t, io)
    const files = schema.files.map((path) => ({ path, text: io.read(path)! }))
    const result = renameTable(files, from, to)
    if ('error' in result) {
      io.err(t(result.error))
      return EXIT.invalid
    }
    const changed = files.flatMap(({ path, text }, i) => (result.edits[i].length ? [{ path, text: applyEdits(text, result.edits[i]) }] : []))
    // never leave a project that no longer reads
    const after = parseFiles(file, (path) => changed.find((f) => f.path === path)?.text ?? io.read(path))
    if (after.errors.length) return report(after, t, io)
    for (const { path, text } of changed) {
      try {
        io.write(path, text)
      } catch (e) {
        return usage(t('cli.cannotWrite', { path, reason: (e as Error).message }))
      }
    }
    io.out(t('cli.renamed', { from, to, count: result.edits.flat().length, files: changed.length }))
    return EXIT.ok
  }
  if (!file || rest.length) return usage(t('cli.needsFile'))
  const format = values.format ?? ''
  if (command === 'export' && !isExportFormat(format)) return usage(t('cli.needsFormat', { formats }))
  if (command === 'import' && !isSourceFormat(format)) return usage(t('cli.needsFormat', { formats: sources }))
  const source = io.read(file)
  if (source == null) return usage(t('cli.cannotRead', { path: file }))

  // one line each, or the rest of a note would no longer be a comment
  const line = (warning: Message) => t(warning).replace(/[\r\n\u2028\u2029]+/g, ' ')

  /** To the screen, or to the file of --output. */
  const deliver = (text: string, warnings: Message[]) => {
    for (const warning of warnings) io.err(t('cli.warning', { text: line(warning) }))
    if (!values.output) {
      io.out(text.replace(/\n$/, ''))
      return EXIT.ok
    }
    try {
      io.write(values.output, text)
    } catch (e) {
      return usage(t('cli.cannotWrite', { path: values.output, reason: (e as Error).message }))
    }
    io.err(t('cli.written', { path: values.output }))
    return EXIT.ok
  }

  if (command === 'import') {
    try {
      const { yaml, warnings } = await importSchema(source, format as SourceFormat)
      return deliver(yaml, warnings)
    } catch (e) {
      const reasons = e instanceof CodedError ? e.details.map((d) => t(d)) : [(e as Error).message]
      for (const reason of reasons) io.err(`${file}: ${reason}`)
      return EXIT.invalid
    }
  }

  const schema = parseFiles(file, io.read)
  if (schema.errors.length) return report(schema, t, io)
  if (command === 'check') {
    for (const warning of checkRelations(schema)) io.err(t('cli.warning', { text: t(warning) }))
    io.out(t('cli.ok', { tables: schema.tables.length, refs: schema.refs.length, files: schema.files.length }))
    return EXIT.ok
  }

  const { text, warnings, filename } = exportSchema(schema, format as ExportFormat)
  // whoever gets the script has to see what was left out of it
  const comment = filename.endsWith('.sql') ? '--' : '//'
  const notes = warnings.map((w) => `${comment} ${t('cli.note', { text: line(w) })}\n`).join('')
  return deliver(notes + text, warnings)
}

const FLAGS = ['nullable', 'pk', 'unique']
const MARKS = { added: '+', removed: '-', changed: '~' } as const

/** "~ column users.email: type int → bigint; nullable no → yes" */
function describe({ kind, object, name, fields }: Change, t: Translate) {
  // only flags are words of ours; a default or a note may well be "no"
  const value = (field: string, text: string) =>
    FLAGS.includes(field) && (text === 'yes' || text === 'no') ? t(`cli.diff.${text}`) : text || '∅'
  const details = fields.map((f) => `${t(`cli.diff.${f.field}`)} ${value(f.field, f.from)} → ${value(f.field, f.to)}`).join('; ')
  // one line for each change
  return `${MARKS[kind]} ${t(`cli.diff.${object}`)} ${name}${details && `: ${details}`}`.replace(/\r?\n/g, '\\n')
}

/** "file:line: message", which editors and CI logs turn into links. */
function report({ errors }: ProjectResult, t: Translate, io: Io) {
  for (const { file, line, message } of errors) io.err(`${file}:${line}: ${t(message)}`)
  io.err(t('cli.failed', { count: errors.length }))
  return EXIT.invalid
}
