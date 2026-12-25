// What the parser rejects, with the message and the line it points at.
import { describe, expect, it } from 'vitest'
import { parseSchema } from './parse'

describe('parser errors', () => {
  it.each([
    ['a:\n  x: int > b.id', 2, 'parse.noTable'],
    ['a:\n  x: int > a.y', 2, 'parse.noColumn'],
    ['a:\n  x: int delete:drop', 2, 'parse.unknownWords'],
    ['a:\n  x: int\n  _indexes: [[y]]', 3, 'parse.indexColumn'],
    ['a: 1', 1, 'parse.columnShape'],
    ['a:\n  x: int\n  x: int', 3, 'parse.yaml'],
    ['{', 1, 'parse.yaml'],
  ])('%j', (text, at, key) => {
    expect(parseSchema(text).errors.map((e) => [e.line, e.message.code])).toEqual([[at, key]])
  })

  it('keeps the tables that are right', () => {
    const schema = parseSchema('good:\n  id: int pk\nbad:\n  x: int > nowhere.id\n')
    expect(schema.tables.map((t) => t.name)).toEqual(['good', 'bad'])
    expect(schema.errors).toHaveLength(1)
  })
})
