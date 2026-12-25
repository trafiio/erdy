import { describe, expect, it } from 'vitest'
import { checkRelations } from './check'
import { parseSchema } from './parse'

const check = (yaml: string) => checkRelations(parseSchema(yaml)).map((m) => m.code)

describe('checkRelations', () => {
  it('accepts keys of the same type, however long', () => {
    expect(check('p:\n  id: serial pk\n  code: varchar(10) unique\nc:\n  a: int > p.id\n  b: string > p.code\n')).toEqual([])
  })

  it.each([
    ['p:\n  id: int pk\nc:\n  a: string > p.id\n', 'check.fkType'],
    ['p:\n  id: bigint pk\nc:\n  a: int > p.id\n', 'check.fkType'],
    ['p:\n  id: int_unsigned pk\nc:\n  a: int > p.id\n', 'check.fkType'],
    ['p:\n  id: int pk\n  n: int\nc:\n  a: int > p.n\n', 'check.fkNotKey'],
  ])('%j', (yaml, key) => {
    expect(check(yaml)).toEqual([key])
  })
})
