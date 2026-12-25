import { importSchema } from '../english'
import { expect } from 'vitest'
import { type Dialect } from '../../packages/core/src/convert'
import { parseSchema } from '../../packages/core/src/schema/parse'

async function structure(script: string, dialect: Dialect) {
  const { yaml } = await importSchema(script, dialect)
  const schema = parseSchema(yaml)
  expect(schema.errors).toEqual([])
  return {
    tables: schema.tables.map((t) => [t.name, t.columns.map((c) => `${c.name}${c.pk ? ' pk' : ''}${c.nullable ? '?' : ''}`)]).sort(),
    refs: schema.refs.map((r) => r.id).sort(),
  }
}

/** What the database reports about itself imports like the script that built it. */
export async function expectSameStructure(fromDatabase: string, script: string, dialect: Dialect) {
  expect(await structure(fromDatabase, dialect)).toEqual(await structure(script, dialect))
}
