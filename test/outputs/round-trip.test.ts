// What SQL import reads must give a script the same database runs again.
import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'
import { exportSchema, importSchema } from '../../packages/core/src/convert'
import { parseSchema } from '../../packages/core/src/schema/parse'

/** camelCase, keywords, a leading underscore, a hyphen, values that look like words */
const source = (quote: (name: string) => string) => {
  const q = quote
  return `CREATE TABLE ${q('User')} (
  id int PRIMARY KEY,
  email varchar(100),
  ${q('deletedAt')} timestamp,
  ${q('order')} int CHECK (${q('order')} >= 0),
  ${q('minAge')} int,
  ${q('_note')} varchar(10) DEFAULT 'no',
  CHECK (${q('minAge')} > 0 OR ${q('minAge')} IS NULL)
);
CREATE TABLE ${q('order-items')} (id int PRIMARY KEY, _owner int REFERENCES ${q('User')} (id));
CREATE UNIQUE INDEX u ON ${q('User')} (email) WHERE (${q('deletedAt')} IS NULL);
CREATE INDEX o ON ${q('User')} (email) WHERE ${q('order')} > 0 AND email <> 'deletedAt';
`
}

const read = async (sql: string, format: 'postgres' | 'sqlite') => {
  const schema = parseSchema((await importSchema(sql, format)).yaml)
  expect(schema.errors).toEqual([])
  return schema
}
const double = (name: string) => `"${name}"`

describe('import, export, run', () => {
  it('postgres', async () => {
    const db = new PGlite()
    await db.exec(source(double)) // the fixture itself is valid
    const script = exportSchema(await read(source(double), 'postgres'), 'postgres', 'en').text
    await new PGlite().exec(script)
    expect(script).toContain(`email <> 'deletedAt'`)
  })

  it('sqlite', async () => {
    new DatabaseSync(':memory:').exec(source(double))
    new DatabaseSync(':memory:').exec(exportSchema(await read(source(double), 'sqlite'), 'sqlite', 'en').text)
  })
})
