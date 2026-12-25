import { createWarnings, type Locale } from '../../i18n'
import type { Schema } from '../../schema/model'
import { Converter, type ExportResult } from '../converter'
import type { ImportModel } from '../import/model'
import { fromDbml } from './from-dbml'
import { toDbml } from './to-dbml'

export class DbmlConverter extends Converter {
  readonly id = 'dbml'
  readonly label = 'DBML'

  export(schema: Schema, locale: Locale): ExportResult {
    const warnings = createWarnings(locale)
    return { text: toDbml(schema, warnings.warn), warnings: warnings.list(), filename: 'erdy.dbml' }
  }

  protected async read(source: string, locale: Locale): Promise<ImportModel> {
    // large library, loaded on demand
    const { Compiler, DEFAULT_ENTRY, MemoryProjectLayout } = await import('@dbml/parse')
    const { mergePartials } = await import('./merge-partials')
    const layout = new MemoryProjectLayout()
    layout.setSource(DEFAULT_ENTRY, source)
    const { parse } = new Compiler(layout)
    const errors: readonly any[] = parse.errors(DEFAULT_ENTRY)
    if (errors.length) {
      const diags = errors.map((e) => ({ message: e.diagnostic, location: { start: { line: e.nodeOrToken.startPos.line + 1 } } }))
      throw Object.assign(new Error(), { diags })
    }
    return fromDbml(mergePartials(parse.rawDb(DEFAULT_ENTRY)), locale)
  }
}
