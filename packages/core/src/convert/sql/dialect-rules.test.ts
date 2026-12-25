import { exportSchema, importSchema } from '../../../../../test/english'
// What SQLite, MariaDB and DuckDB do differently.
import { describe, expect, it } from 'vitest'
import { EXPORT_FORMATS, FORMAT_GROUPS, type Dialect } from '..'
import { parseSchema } from '../../schema/parse'

const out = (yaml: string, format: Dialect) => exportSchema(parseSchema(yaml), format)
const sql = (yaml: string, format: Dialect) => out(yaml, format).text

const linked = 'c:\n  id: serial pk\n  p_id: int > p.id delete:cascade\np:\n  id: int pk\n'

describe('format list', () => {
  it('puts every format in one group', () => {
    expect(Object.values(FORMAT_GROUPS).flat()).toEqual(Object.keys(EXPORT_FORMATS))
  })
})

describe.each(['sqlite', 'duckdb', 'mariadb'] as const)('%s schemas', (format) => {
  it('become a name prefix', () => {
    const result = out('auth.users:\n  id: int pk\nposts:\n  u: int > auth.users.id\n', format)
    expect(result.text).toContain('auth_users')
    expect(result.text).not.toContain('CREATE SCHEMA')
    expect(result.warnings.join()).toContain('the name is prefixed')
  })
})

describe.each(['sqlite', 'duckdb'] as const)('%s foreign keys', (format) => {
  it('are written inside the table, which comes after the one it refers to', () => {
    const text = sql(linked, format)
    expect(text).not.toContain('ALTER TABLE')
    expect(text.indexOf('CREATE TABLE "p"')).toBeLessThan(text.indexOf('CREATE TABLE "c"'))
  })
})

describe('SQLite', () => {
  it('auto-increments a single integer primary key', () => {
    const text = sql(linked, 'sqlite')
    expect(text).toContain('"id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT')
    expect(text).not.toContain('pk_c')
  })

  it('cannot auto-increment part of a key, and says so', () => {
    const result = out('t:\n  a: serial pk\n  b: int pk\n', 'sqlite')
    expect(result.text).not.toContain('AUTOINCREMENT')
    expect(result.warnings).toHaveLength(1)
  })

  it('keeps enums as checked text, booleans as numbers and notes as comments', () => {
    const text = sql("_types: {s: [a, b]}\nt:\n  _note: Table\n  c: s = a\n  d: bool = true\n  u: uuid = uuid()\n", 'sqlite')
    expect(text).toContain('"c" TEXT DEFAULT \'a\' NOT NULL')
    expect(text).toContain('CHECK ("c" IN (\'a\', \'b\'))')
    expect(text).toContain('"d" BOOLEAN DEFAULT 1')
    expect(text).toContain('DEFAULT (lower(hex(randomblob(16))))')
    expect(text).toContain('-- t: Table')
  })
})

describe('DuckDB', () => {
  it('counts with a sequence that starts after the sample rows', () => {
    const text = sql('t:\n  id: serial pk\n  _records: [{id: 7}]\n', 'duckdb')
    expect(text).toContain('CREATE SEQUENCE "seq_t_id" START 8;')
    expect(text).toContain('DEFAULT nextval(\'"seq_t_id"\')')
  })

  it('drops cascading actions', () => {
    const result = out(linked, 'duckdb')
    expect(result.text).not.toContain('CASCADE;')
    expect(result.text).not.toMatch(/REFERENCES .* ON DELETE/)
    expect(result.warnings.join()).toContain('ON DELETE CASCADE')
  })

  it.each([
    ['a circle', 'a:\n  id: int pk\n  b: int > b.id\nb:\n  id: int pk\n  a: int > a.id\n', 1, 'circle'],
    ['different types', 'p:\n  id: bigint pk\nc:\n  p: int > p.id\n', 0, 'same type'],
    ['a column that is no key', 'p:\n  id: int\nc:\n  p: int > p.id\n', 0, 'to be a key'],
  ])('leaves out a foreign key with %s', (_, yaml, kept, message) => {
    const result = out(yaml, 'duckdb')
    expect(result.text.match(/FOREIGN KEY \(/g) ?? []).toHaveLength(kept)
    expect(result.warnings.join()).toContain(message)
  })
})

describe('MariaDB', () => {
  it('indexes JSON columns, which MySQL cannot', () => {
    const yaml = 't:\n  id: int pk\n  m: json\n  _indexes: [[m]]\n'
    expect(sql(yaml, 'mariadb')).toContain('CREATE INDEX')
    expect(sql(yaml, 'mysql')).not.toContain('CREATE INDEX')
  })

  it('has a UUID type and no expression index', () => {
    const result = out('t:\n  id: uuid pk\n  n: string\n  _indexes: [{columns: [lower(n)]}]\n', 'mariadb')
    expect(result.text).toContain('`id` UUID NOT NULL')
    expect(result.text).not.toContain('CREATE INDEX')
    expect(result.warnings.join()).toContain('expression')
    expect(sql('t:\n  id: uuid pk\n', 'mysql')).toContain('CHAR(36)')
  })
})

describe('import of scripts written by hand or dumped', () => {
  const read = async (script: string, dialect: Dialect) => (await importSchema(script, dialect)).yaml

  it('reads what SQLite stores', async () => {
    const yaml = await read(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, [full name] TEXT,
      made DATETIME DEFAULT (datetime('now')), token TEXT DEFAULT (lower(hex(randomblob(16)))));
      CREATE TABLE sqlite_sequence(name,seq);
      CREATE INDEX by_name ON users ("full name" COLLATE NOCASE DESC);`, 'sqlite')
    expect(yaml).toContain('id: serial pk')
    expect(yaml).toContain('full name: text?')
    expect(yaml).toContain('made: datetime? = now()')
    expect(yaml).toContain('token: uuid? = uuid()')
    expect(yaml).toContain('name: by_name')
    expect(yaml).not.toContain('sqlite_sequence')
  })

  it('reads a MariaDB JSON column from its dump', async () => {
    const yaml = await read('CREATE TABLE `t` (`m` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`m`)));', 'mariadb')
    expect(yaml).toContain('m: json?')
    expect(yaml).not.toContain('json_valid')
  })

  it('reads what DuckDB exports', async () => {
    const yaml = await read(`CREATE TYPE mood AS ENUM ( 'ok', 'sad' );
      CREATE TABLE users(m ENUM('ok', 'sad'), s STRUCT(a INTEGER, b VARCHAR), tags VARCHAR[]);`, 'duckdb')
    expect(yaml).toContain('mood: [ok, sad]')
    expect(yaml).not.toContain('users_m')
    expect(yaml).toContain('s: json?')
    expect(yaml).toContain('tags: varchar[]?')
  })
})
