import { describe, expect, it } from 'vitest'
import { toDbml } from '../convert/dbml/to-dbml'
import { importSchema, toSql } from '../convert'
import { parseSchema } from './parse'

const SOURCE = `_project:
  name: Shop
  database: PostgreSQL
  note: Orders

_notes:
  todo: |
    Split addresses
    later

users:
  _alias: U
  id: serial pk
  email: string
  joined: date?
  active: bool = true
  _indexes:
    - unique: ['lower(email)']
    - columns: [email]
      type: hash
  _records:
    - {id: 1, email: "o'neil@x.io", joined: "2024-02-01", active: false}
    - {id: 2, email: b@x.io, joined: null}

order items:
  line no: int pk
  user id: int > U.id
  note: string?

notes:
  id: int pk
  item: int > "order items"."line no"
  _refs:
    - (item) > "order items".(line no)

_groups:
  sales: [U, order items]
`

const messages = (text: string) => parseSchema(text).errors.map((e) => e.message.code)

describe('features DBML also has', () => {
  const schema = parseSchema(SOURCE)

  it('reads aliases, spaced names, records, notes and the project', () => {
    expect(schema.errors).toEqual([])
    expect(schema.refs.map((r) => `${r.from.table}.${r.from.column} > ${r.to.table}.${r.to.column}`)).toEqual([
      'order items.user id > users.id',
      'notes.item > order items.line no',
      'notes.item > order items.line no',
    ])
    expect(schema.groups[0].tables).toEqual(['users', 'order items'])
    expect(schema.tables[0].alias).toBe('U')
    expect(schema.tables[0].records).toHaveLength(2)
    expect(schema.notes).toEqual([{ name: 'todo', text: 'Split addresses\nlater' }])
    expect(schema.project).toEqual({ name: 'Shop', database: 'PostgreSQL', note: 'Orders' })
  })

  it('reports mistakes', () => {
    expect(messages('a:\n  id: int\n  _records:\n    - {nope: 1}\n')).toEqual(['parse.noColumn'])
    expect(messages('a:\n  _alias: b\n  id: int\nb:\n  id: int\n')).toEqual(['parse.alias'])
    expect(messages('_project:\n  colour: red\n')).toEqual(['parse.projectShape'])
  })

  it('writes indexes and rows for each database', () => {
    const pg = toSql(schema, 'postgres').sql
    expect(pg).toContain('-- Shop\n-- Orders')
    expect(pg).toContain('ON "users" ((lower(email)));')
    expect(pg).toContain('ON "users" USING hash ("email");')
    expect(pg).toContain(`INSERT INTO "users" ("id", "email", "joined", "active") VALUES (1, 'o''neil@x.io', '2024-02-01', FALSE);`)
    expect(pg).toContain(`pg_get_serial_sequence('"users"', 'id')`)
    expect(pg).toContain('CREATE TABLE "order items"')
    expect(toSql(schema, 'mysql').sql).toContain('(`email`) USING HASH;')
    expect(toSql(schema, 'oracle').sql).toContain("DATE '2024-02-01'")
    const mssql = toSql(schema, 'mssql')
    expect(mssql.sql).toContain('SET IDENTITY_INSERT [users] ON;')
    expect(mssql.sql).not.toContain('lower(email)')
    expect(mssql.warnings).toHaveLength(2)
  })

  it('survives a trip through DBML', async () => {
    const { yaml, warnings } = await importSchema(toDbml(schema), 'dbml')
    expect(warnings).toEqual([])
    const back = parseSchema(yaml)
    expect(back.errors).toEqual([])
    expect(back.project).toEqual(schema.project)
    expect(back.notes.map((n) => n.name)).toEqual(['todo'])
    const users = back.tables.find((t) => t.name === 'users')!
    expect(users.alias).toBe('U')
    expect(users.indexes).toMatchObject([{ columns: ['lower(email)'], unique: true }, { columns: ['email'], type: 'hash' }])
    expect(users.records).toHaveLength(2)
    expect(users.records![0]).toMatchObject({ id: 1, email: "o'neil@x.io", active: false })
    expect(back.tables.map((t) => t.name)).toContain('order items')
  })

})
