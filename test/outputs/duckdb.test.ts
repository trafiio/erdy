// The DuckDB script must run.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DuckDBInstance } from '@duckdb/node-api'
import { expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { schemaOf, valid } from './fixtures'
import { expectSameStructure } from './read-back'

it.each(valid)('$name runs and imports from EXPORT DATABASE', async (fixture) => {
  const schema = schemaOf(fixture)
  const instance = await DuckDBInstance.create(':memory:')
  const db = await instance.connect()
  const script = exportSchema(schema, 'duckdb', 'en').text
  await db.run(script)
  const rows = (await db.runAndReadAll('SELECT count(*) FROM information_schema.tables')).getRows()
  expect(Number(rows[0][0])).toBeGreaterThanOrEqual(schema.tables.filter((t) => t.columns.length).length)
  const dir = mkdtempSync(join(tmpdir(), 'erdy-'))
  try {
    // DuckDB cannot export a table that refers to itself
    const exported = await db.run(`EXPORT DATABASE '${dir}'`).then(() => true, (error: Error) => {
      if (!error.message.includes('self-referencing')) throw error
      return false
    })
    if (exported) await expectSameStructure(readFileSync(join(dir, 'schema.sql'), 'utf8'), script, 'duckdb')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  db.closeSync()
  instance.closeSync()
})
