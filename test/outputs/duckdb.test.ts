// The DuckDB script must run.
import { DuckDBInstance } from '@duckdb/node-api'
import { expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { schemaOf, valid } from './fixtures'

it.each(valid)('$name runs', async (fixture) => {
  const schema = schemaOf(fixture)
  const instance = await DuckDBInstance.create(':memory:')
  const db = await instance.connect()
  await db.run(exportSchema(schema, 'duckdb', 'en').text)
  const rows = (await db.runAndReadAll('SELECT count(*) FROM information_schema.tables')).getRows()
  expect(Number(rows[0][0])).toBeGreaterThanOrEqual(schema.tables.filter((t) => t.columns.length).length)
  db.closeSync()
  instance.closeSync()
})
