import { describe, expect, it } from 'vitest'
import { diffSchemas } from './diff'
import { parseSchema } from './parse'

const parsed = (yaml: string) => {
  const schema = parseSchema(yaml)
  expect(schema.errors).toEqual([])
  return schema
}
const diff = (before: string, after: string) => diffSchemas(parsed(before), parsed(after))
const short = (before: string, after: string) =>
  diff(before, after).map((c) => [c.kind, c.object, c.name, ...c.fields.map((f) => `${f.field}: ${f.from} -> ${f.to}`)].join(' '))

const users = 'users:\n  id: int pk\n  email: string\n'

describe('diffSchemas', () => {
  it('finds nothing between two ways to write the same database', () => {
    const inline = `${users}posts:\n  id: int pk\n  author: int > users.id\n`
    const apart = `_groups:\n  g: [users]\nposts:\n  id: int pk\n  author: int\nusers:\n  _color: "#000"\n  id: int pk\n  email: string\n  _records:\n    - {id: 1, email: a}\n_notes:\n  n: hello\n`
    expect(diff(inline, apart.replace('  email: string\n', '  email: string\n  _refs:\n    - (id) < posts.(author)\n'))).toEqual([])
    expect(diff('t:\n  a: string unique\n', 't:\n  a: string\n  _indexes:\n    - unique: [a]\n')).toEqual([])
  })

  it('lists tables and columns', () => {
    expect(short(`${users}old:\n  id: int pk\n`, 'users:\n  id: int pk\n  email: varchar(200)? unique = \'x\'\n  phone: string\nposts:\n  id: int pk\n')).toEqual([
      'removed table old',
      'added table posts',
      "changed column users.email type: string -> varchar(200) nullable: no -> yes unique: no -> yes default:  -> 'x'",
      'added column users.phone',
    ])
  })

  it('lists indexes, checks, relations and enum values', () => {
    const before = `_types:\n  status: [on, off]\n${users}  state: status\nposts:\n  id: int pk\n  author: int > users.id delete:cascade\n`
    const after = `_types:\n  status: [on, off, gone]\n${users}  state: status\n  _indexes:\n    - unique: [email]\n      where: state = 'on'\n  _checks:\n    - id > 0\nposts:\n  id: int pk\n  author: int > users.id\n`
    expect(short(before, after)).toEqual([
      'changed enum status values: on, off -> on, off, gone',
      "added index users unique (email) where state = 'on'",
      'added check users (id > 0)',
      'changed relation posts.author > users.id actions: delete:cascade -> ',
    ])
  })
})
