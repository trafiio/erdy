import { describe, expect, it } from 'vitest'
import { parseFiles, resolvePath } from './include'
import { parseSchema } from './parse'

describe('resolvePath', () => {
  it.each([
    ['erdy.yml', 'modules/a.yml', 'modules/a.yml'],
    ['db/erdy.yml', './a.yml', 'db/a.yml'],
    ['db/modules/b.yml', '../shared/c.yml', 'db/shared/c.yml'],
    ['../db/erdy.yml', '../a.yml', '../a.yml'],
    ['erdy.yml', '../../a.yml', '../../a.yml'],
    ['/srv/db/erdy.yml', 'a.yml', '/srv/db/a.yml'],
    ['C:/db/erdy.yml', 'a.yml', 'C:/db/a.yml'],
  ])('from %s, %s is %s', (from, target, path) => expect(resolvePath(from, target)).toBe(path))
})

describe('parseFiles', () => {
  const read = (files: Record<string, string>) => (path: string) => files[path] ?? null

  it.each([
    ['/srv/db/erdy.yml', '/srv/db/erdy.yml'],
    ['./erdy.yml', 'erdy.yml'],
    ['db\\erdy.yml', 'db/erdy.yml'],
  ])('reads the entry file %s', (entry, path) => {
    expect(parseFiles(entry, read({ [path]: 't:\n  id: int\n' })).files).toEqual([path])
  })

  it('merges settings of all files', () => {
    const schema = parseFiles('a.yml', read({
      'a.yml': '_include: b.yml\n_groups:\n  main: [x, y]\nx:\n  _use: stamps\n  id: int pk\n',
      'b.yml': '_partials:\n  stamps:\n    made: datetime\n_notes:\n  hi: there\ny:\n  id: int > x.id\n  _records:\n    - {id: 1}\n    - {id: 1}\n',
    }))
    expect(schema.errors).toEqual([])
    expect(schema.tables.map((t) => [t.name, t.columns.map((c) => c.name)])).toEqual([['y', ['id']], ['x', ['made', 'id']]])
    expect(schema.groups[0].tables).toEqual(['x', 'y'])
    expect(schema.notes).toHaveLength(1)
    expect(schema.tables[0].records).toEqual([{ id: 1 }, { id: 1 }])
  })

  it('refuses a name defined in two files', () => {
    const { errors } = parseFiles('a.yml', read({ 'a.yml': '_include: b.yml\n_types:\n  s: [a]\n', 'b.yml': '_types:\n  s: [b]\n' }))
    expect(errors.map((e) => [e.file, e.line, e.message.code])).toEqual([['a.yml', 3, 'parse.duplicateKey']])
  })
})

describe('a single text', () => {
  it('says that _include needs the command line and still draws the rest', () => {
    const schema = parseSchema('_include: a.yml\nt:\n  id: int\n')
    expect(schema.errors.map((e) => e.message.code)).toEqual(['parse.include'])
    expect(schema.tables.map((t) => t.name)).toEqual(['t'])
  })
})
