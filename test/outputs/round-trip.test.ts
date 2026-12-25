// What SQL import reads must give a script the same database runs again.
import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'
import { exportSchema, importSchema } from '../../packages/core/src/convert'
import { parseSchema } from '../../packages/core/src/schema/parse'
import { applyEdits, renameTable } from '../../packages/core/src/schema/rename'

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

  it('postgres, after renaming a table its checks name', async () => {
    const yaml = 'User:\n  id: int pk\n  age: int\n  _checks:\n    - User.age > 0\n  _indexes:\n    - columns: [age]\n      where: User.age > 1\n'
    for (const name of ['people', 'AppUser', 'order']) {
      const result = renameTable([{ path: 'a.yml', text: yaml }], 'User', name)
      if ('error' in result) throw new Error(result.error.key)
      await new PGlite().exec(exportSchema(parseSchema(applyEdits(yaml, result.edits[0])), 'postgres', 'en').text)
    }
    await new PGlite().exec(exportSchema(parseSchema(yaml), 'postgres', 'en').text)
  })
})
