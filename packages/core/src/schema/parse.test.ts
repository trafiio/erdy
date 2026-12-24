import { describe, it, expect } from 'vitest'
import { parseColumn, parseSchema } from './parse'
import { sample } from './sample'

describe('parseColumn', () => {
  it('reads type, null, keys and default', () => {
    expect(parseColumn('varchar(255) unique')).toMatchObject({ type: 'varchar(255)', unique: true })
    expect(parseColumn('string?')).toMatchObject({ type: 'string', nullable: true })
    expect(parseColumn('decimal(10, 2) = 0')).toMatchObject({ type: 'decimal(10, 2)', def: '0' })
    expect(parseColumn('datetime = now()').def).toBe('now()')
    expect(parseColumn("string = 'a > b.c' unique")).toMatchObject({ def: "'a > b.c'", unique: true, refs: [] })
    expect(parseColumn('int = -1').def).toBe('-1')
  })
  it('reads relations', () => {
    expect(parseColumn('int pk > posts.id').refs).toEqual([{ op: '>', table: 'posts', column: 'id' }])
    expect(parseColumn('int - users.id').refs[0].op).toBe('-')
    expect(parseColumn('int <> tags.id').refs[0].op).toBe('<>')
    expect(parseColumn('int = 5 > a.id')).toMatchObject({ def: '5', refs: [{ table: 'a' }] })
  })
  it('reports unknown words', () => {
    expect(parseColumn('int primary').unknown).toEqual(['primary'])
  })
})

describe('parseSchema', () => {
  it('parses the example without errors', () => {
    const s = parseSchema(sample('en'))
    expect(s.errors).toEqual([])
    expect(s.tables.map((t) => t.name)).toEqual(['users', 'posts', 'profiles', 'post_tags', 'tags'])
    expect(s.refs).toHaveLength(4)
  })
  it('reports the right line for a bad reference', () => {
    const s = parseSchema('a:\n  id: int pk\n  b_id: int > b.id\n')
    expect(s.errors).toMatchObject([{ line: 3 }])
    expect(s.tables).toHaveLength(1)
  })
  it('marks broken YAML as fatal', () => {
    expect(parseSchema('a:\n  id: int\n id: x').fatal).toBe(true)
  })
  it('tolerates empty files, empty tables and missing types', () => {
    expect(parseSchema('').tables).toEqual([])
    expect(parseSchema('a:\n').tables).toHaveLength(1)
    expect(parseSchema('a:\n  id:\n').errors).toHaveLength(1)
  })
})

describe('_types', () => {
  const head = '_types:\n  st: [a, b]\n  money: decimal(12,2)\n  state: st\n'
  it('reads enums and aliases, and _types is not a table', () => {
    const s = parseSchema(head + 't:\n  x: st = a\n  y: money?\n  z: state\n')
    expect(s.errors).toEqual([])
    expect(s.tables.map((t) => t.name)).toEqual(['t'])
    expect(s.tables[0].columns).toMatchObject([
      { type: 'st', enum: { name: 'st', values: ['a', 'b'] } },
      { type: 'money', base: 'decimal(12,2)', nullable: true },
      { type: 'state', enum: { name: 'st' } },
    ])
  })
  it('works when _types comes after the tables', () => {
    expect(parseSchema('t:\n  x: st\n_types:\n  st: [a]\n').tables[0].columns[0].enum!.name).toBe('st')
  })
  it('reports bad enum defaults, duplicates and cycles', () => {
    expect(parseSchema(head + 't:\n  x: st = c\n').errors).toHaveLength(1)
    expect(parseSchema('_types:\n  st: [a, a]\n').errors).toHaveLength(1)
    expect(parseSchema('_types:\n  a: b\n  b: a\n').errors.length).toBeGreaterThan(0)
  })
})
