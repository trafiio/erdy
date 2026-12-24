import { parseArgs } from 'node:util'
import { EXPORT_FORMATS, exportSchema, isExportFormat } from '@erdy/core/convert'
import { parseFiles, type ProjectResult } from '@erdy/core/schema/include'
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
  lang: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const

const parse = (argv: string[]) => parseArgs({ args: argv, options: OPTIONS, allowPositionals: true })

export function run(argv: string[], io: Io): number {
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

  if (values.version) {
    io.out(version)
    return EXIT.ok
  }
  if (values.help || !command) {
    io.out(t('cli.usage', { formats }))
    return values.help ? EXIT.ok : EXIT.usage
  }
  const usage = (message: string) => {
    io.err(message)
    return EXIT.usage
  }
  if (command !== 'check' && command !== 'export') return usage(t('cli.unknownCommand', { command }))
  if (!file || rest.length) return usage(t('cli.needsFile'))
  const format = values.format ?? ''
  if (command === 'export' && !isExportFormat(format)) return usage(t('cli.needsFormat', { formats }))
  if (io.read(file) == null) return usage(t('cli.cannotRead', { path: file }))

  const schema = parseFiles(file, io.read)
  if (schema.errors.length) return report(schema, t, io)
  if (command === 'check') {
    io.out(t('cli.ok', { tables: schema.tables.length, refs: schema.refs.length, files: schema.files.length }))
    return EXIT.ok
  }

  if (!isExportFormat(format)) return EXIT.usage
  const { text, warnings } = exportSchema(schema, format, locale)
  for (const warning of warnings) io.err(t('cli.warning', { text: warning }))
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

/** "file:line: message", which editors and CI logs turn into links. */
function report({ errors }: ProjectResult, t: Translate, io: Io) {
  for (const { file, line, message } of errors) io.err(`${file}:${line}: ${t(message)}`)
  io.err(t('cli.failed', { count: errors.length }))
  return EXIT.invalid
}
