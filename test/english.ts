// Lets tests of the library read its codes as English sentences.
import { exportSchema as write, importSchema as read, toSql as sql, type Dialect, type ExportFormat, type SourceFormat } from '../packages/core/src/convert'
import { CodedError, type Message } from '../packages/core/src/messages'
import type { Schema } from '../packages/core/src/schema/model'
import { translator } from '../packages/cli/src/i18n'

export const english = translator('en')
const words = (warnings: Message[]) => warnings.map((w) => english(w).replace(/[\r\n\u2028\u2029]+/g, ' '))

export function exportSchema(schema: Schema, format: ExportFormat) {
  const { warnings, ...rest } = write(schema, format)
  return { ...rest, warnings: words(warnings) }
}

export function toSql(schema: Schema, dialect: Dialect) {
  const { warnings, ...rest } = sql(schema, dialect)
  return { ...rest, warnings: words(warnings) }
}

export async function importSchema(source: string, format: SourceFormat) {
  try {
    const { warnings, ...rest } = await read(source, format)
    return { ...rest, warnings: words(warnings) }
  } catch (e) {
    throw e instanceof CodedError ? new Error(e.details.map((d) => english(d)).join('\n')) : e
  }
}
