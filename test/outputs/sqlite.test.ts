// The SQLite script must run, with foreign keys enforced.
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { fixtures, schemaOf, valid } from './fixtures'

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
