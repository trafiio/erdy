// The PostgreSQL script must run on a real server.
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { schemaOf, valid } from './fixtures'

it.each(valid)('$name runs', async (fixture) => {
  const schema = schemaOf(fixture)
  const db = new PGlite()
  await db.exec(exportSchema(schema, 'postgres', 'en').text)
  const { rows } = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema')")
  expect(rows[0].count).toBeGreaterThanOrEqual(schema.tables.filter((t) => t.columns.length).length)
  await db.close()
})
