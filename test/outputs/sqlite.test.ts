// The SQLite script must run, with foreign keys enforced.
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { fixtures, schemaOf, valid } from './fixtures'
import { expectSameStructure } from './read-back'

function run(text: string) {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(text)
  return db
}

it.each(valid)('$name runs and its sample rows keep the foreign keys', (fixture) => {
  const db = run(exportSchema(schemaOf(fixture), 'sqlite', 'en').text)
  expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  db.close()
})

it('creates every table, whatever the names', () => {
  for (const fixture of fixtures.filter((f) => f.name === 'reserved' || f.name === 'complete')) {
    const schema = schemaOf(fixture)
    const db = run(exportSchema(schema, 'sqlite', 'en').text)
    const { count } = db.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").get() as { count: number }
    expect(count).toBeGreaterThanOrEqual(schema.tables.filter((t) => t.columns.length).length)
  }
})

it.each(valid)('$name imports from the schema SQLite stores', async (fixture) => {
  const script = exportSchema(schemaOf(fixture), 'sqlite', 'en').text
  const db = run(script)
  const stored = db.prepare('SELECT sql FROM sqlite_master WHERE sql IS NOT NULL').all() as { sql: string }[]
  db.close()
  await expectSameStructure(stored.map((row) => `${row.sql};`).join('\n'), script, 'sqlite')
})
