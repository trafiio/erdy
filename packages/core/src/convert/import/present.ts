import { msg, translate, type Locale, type Message } from '../../i18n'
import type { ImportResult, SourceFormat } from './model'

/** Guesses the source format from the file name, keeping the chosen SQL dialect. */
export const formatForFile = (filename: string, current: SourceFormat): SourceFormat =>
  filename.endsWith('.dbml') ? 'dbml' : current === 'dbml' ? 'postgres' : current

/** Puts the warnings on top of the YAML and builds a short status message. */
export function presentImport({ yaml, warnings }: ImportResult, locale: Locale): { yaml: string; message: Message } {
  return {
    yaml: warnings.map((w) => `# ${translate(locale, 'note.prefix', { text: w.replace(/\s+/g, ' ') })}\n`).join('') + yaml,
    message: warnings.length ? msg('import.doneNotes', { count: warnings.length }) : msg('import.done'),
  }
}
