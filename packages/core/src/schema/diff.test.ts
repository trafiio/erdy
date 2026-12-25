import { describe, expect, it } from 'vitest'
import { exportSchema } from '../convert'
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

/** Every change that alters the SQL has to show in the diff. */
describe('diffSchemas and the SQL export', () => {
  const base = `_types:
  status: [on, off]
  money: decimal(10,2)
users:
  _note: People
  id: serial pk
  email: varchar(100) unique
  state: status = on
  total: money
  age:
    type: int
    check: age > 0
  team: int? > teams.id delete:cascade
  _indexes:
    - [age, team]
    - {columns: [age], unique: true, name: by_age}
    - {columns: [email], where: age > 1}
  _checks:
    - age < 200
teams:
  id: int pk
`
  it.each([
    ['status: [on, off]', 'status: [on, off, gone]'],
    ['decimal(10,2)', 'decimal(12,2)'],
    ['_note: People', '_note: Persons'],
    ['id: serial pk', 'id: bigserial pk'],
    ['varchar(100) unique', 'varchar(100)'],
    ['status = on', 'status = off'],
    ['age > 0', 'age >= 0'],
    ['int? >', 'int >'],
    ['delete:cascade', 'delete:restrict'],
    ['[age, team]', '[team, age]'],
    ['name: by_age', 'name: by_years'],
    ['where: age > 1', 'where: age > 2'],
    ['age < 200', 'age < 150'],
    ['teams:\n  id: int pk', 'teams:\n  id: int pk\n  name: string'],
  ])('%s -> %s', (from, to) => {
    const old = parsed(base)
    const next = parsed(base.replace(from, to))
    expect(exportSchema(next, 'postgres', 'en').text).not.toBe(exportSchema(old, 'postgres', 'en').text)
    expect(diffSchemas(old, next)).not.toEqual([])
  })
})
