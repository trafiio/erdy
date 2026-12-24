import { translate, type Locale } from '../i18n'
import type { Schema } from '../schema/model'
import type { ImportModel, ImportResult, SourceFormat } from './import/model'
import { writeYaml } from './import/write-yaml'

export interface ExportResult {
  text: string
  warnings: string[]
  filename: string
}

/** One target format. */
export abstract class Exporter {
  abstract readonly id: string
  abstract readonly label: string

  abstract export(schema: Schema, locale: Locale): ExportResult
}

/** One source and target format. Subclasses turn it from and into the shared models. */
export abstract class Converter extends Exporter {
  abstract readonly id: SourceFormat

  protected abstract read(source: string, locale: Locale): ImportModel | Promise<ImportModel>

  async import(source: string, locale: Locale): Promise<ImportResult> {
    try {
      const model = await this.read(source, locale)
      if (!model.tables.length) throw new Error(translate(locale, 'import.noTables'))
      return writeYaml(model)
    } catch (e: any) {
      const diags = e.diags?.slice(0, 3).map((d: any) => translate(locale, 'editor.lineError', { line: d.location?.start?.line ?? '?', message: d.message }))
      throw new Error(diags?.join('\n') ?? e.message ?? String(e))
    }
  }
}
