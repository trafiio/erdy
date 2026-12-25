import { CodedError, msg, type Message } from '../messages'
import type { Schema } from '../schema/model'
import type { ImportModel, ImportResult } from './import/model'
import { writeYaml } from './import/write-yaml'

export interface ExportResult {
  text: string
  warnings: Message[]
  filename: string
}

/** One target format. */
export abstract class Exporter {
  abstract readonly id: string
  abstract readonly label: string

  abstract export(schema: Schema): ExportResult
}

/** One source and target format. Subclasses turn it from and into the shared models. */
export abstract class Converter extends Exporter {
  abstract readonly id: string

  protected abstract read(source: string): ImportModel | Promise<ImportModel>

  async import(source: string): Promise<ImportResult> {
    try {
      const model = await this.read(source)
      if (!model.tables.length) throw new CodedError(msg('import.noTables'))
      return writeYaml(model)
    } catch (e: any) {
      if (!e.diags) throw e
      throw new CodedError(...e.diags.slice(0, 3).map((d: any) => msg('import.syntax', { line: d.location?.start?.line ?? '?', message: d.message })))
    }
  }
}
