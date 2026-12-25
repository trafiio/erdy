import { toSql, importSchema } from '../../../../test/english'
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseSchema } from '../schema/parse'
import { DIALECTS, type Dialect } from './index'
import { toDbml } from './dbml/to-dbml'
import { normalizeType } from './index'
import { SAMPLE } from '../schema/sample'
import type { Schema } from '../schema/model'
import type { SourceFormat } from './index'

const readDocs = (file: string) => {
  const html = readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8')
  return {
    anchors: [...html.matchAll(/<h2 id="(\w+)"/g)].map((m) => m[1]),
    examples: [...html.matchAll(/<pre data-yaml><code>([\s\S]*?)<\/code><\/pre>/g)]
      .map((m) => m[1].replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&')),
  }
}
const english = readDocs('docs/index.html')
const { examples } = english
const ok = (yaml: string) => {
  const schema = parseSchema(yaml)
  expect(schema.errors).toEqual([])
  return schema
}
const sql = (yaml: string, d: Dialect) => toSql(ok(yaml), d).sql

it('every docs example is valid and exports', () => {
  expect(examples.length).toBeGreaterThan(8)
  for (const yaml of examples) {
    const schema = ok(yaml)
    for (const d in DIALECTS) toSql(schema, d as Dialect)
    toDbml(schema)
  }
})

it.each(['docs/zh.html', 'docs/vi.html'])('%s covers the same sections and examples as the English docs', (file) => {
  const other = readDocs(file)
  expect(other.anchors).toEqual(english.anchors)
  // only comments and notes may differ between languages
  const structure = (yaml: string) => {
    const { tables, refs } = ok(yaml)
    return { refs: refs.map((r) => r.id), tables: tables.map((t) => [t.name, t.columns.map((c) => [c.name, c.type, c.nullable, c.pk, c.def])]) }
  }
  expect(other.examples.map(structure)).toEqual(examples.map(structure))
})

describe('constraints', () => {
  const y = 'p:\n  a: int pk\n  b: int pk\nc:\n  id: int pk\n  x: int?\n  y: int?\n  _refs:\n    - (x, y) > p.(a, b) delete:set-null update:cascade\n  _indexes:\n    - unique: [x, y]\n  _checks:\n    - x > 0\n'
  it('composite foreign keys, unique, check and actions', () => {
    const out = sql(y, 'postgres')
    expect(out).toContain('FOREIGN KEY ("x", "y") REFERENCES "p" ("a", "b") ON DELETE SET NULL ON UPDATE CASCADE')
    expect(out).toContain('UNIQUE ("x", "y")')
    expect(out).toContain('CHECK (x > 0)')
  })
  it('drops actions a database does not support', () => {
    const out = toSql(ok(y), 'oracle')
    expect(out.sql).toContain('ON DELETE SET NULL')
    expect(out.sql).not.toContain('REFERENCES p (a, b) ON DELETE SET NULL ON UPDATE')
    expect(out.warnings).toHaveLength(1)
  })
  it('SQL Server drops the second cascade, Oracle grants across schemas', () => {
    const two = toSql(ok('u:\n  id: int pk\nc:\n  a: int > u.id delete:cascade\n  b: int > u.id delete:cascade\n'), 'mssql')
    expect(two.sql.match(/ON DELETE CASCADE/g)).toHaveLength(1)
    expect(two.warnings).toHaveLength(1)
    expect(sql('x.u:\n  id: int pk\ny.c:\n  u: int > x.u.id\n', 'oracle')).toContain('GRANT REFERENCES ON x.u TO y;')
  })
  it('reports set-null on NOT NULL columns and mismatched _refs', () => {
    expect(parseSchema('a:\n  id: int pk\n  p: int > a.id delete:set-null\n').errors).toHaveLength(1)
    expect(parseSchema('a:\n  id: int pk\n  _refs:\n    - (id) > a.(id, x)\n').errors).toHaveLength(1)
  })
})

describe('organisation', () => {
  it('schemas, column notes, partials and groups', () => {
    const s = ok('_partials:\n  t:\n    at: datetime\n    id: bigint\n_groups:\n  g: [s.a]\ns.a:\n  id: int pk\n  _use: t\n  n:\n    type: int\n    note: a note\n')
    expect(s.tables[0].columns.map((c) => `${c.name}:${c.type}`)).toEqual(['id:int', 'at:datetime', 'n:int'])
    expect(s.groups).toMatchObject([{ name: 'g', tables: ['s.a'] }])
    expect(toSql(s, 'postgres').sql).toContain('CREATE SCHEMA IF NOT EXISTS "s";')
    expect(toSql(s, 'postgres').sql).toContain(`COMMENT ON COLUMN "s"."a"."n" IS 'a note';`)
    expect(toSql(s, 'mysql').sql).toContain("COMMENT 'a note'")
    expect(toSql(s, 'mssql').sql).toContain('sp_addextendedproperty')
  })
  it('reports a missing partial or group table', () => {
    expect(parseSchema('a:\n  _use: x\n').errors).toHaveLength(1)
    expect(parseSchema('_groups:\n  g: [x]\n').errors).toHaveLength(1)
  })
})

describe('DBML and SQL import', () => {
  const shape = (s: Schema) => ({
    tables: s.tables.map((t) => [t.name, t.columns.map((c) => [c.name, c.pk, c.unique, c.nullable])]).sort(),
    refs: s.refs.map((r) => r.id).sort(),
  })
  it('YAML -> DBML -> YAML keeps the structure', async () => {
    const full = SAMPLE + '\nblog.extra:\n  a: int pk\n  b: int pk\n  s:\n    type: string = "it\'s"\n    note: "two\\nlines"\n    check: s <> \'\'\n  _color: "#aabbcc"\n  _note: a note\n  _checks: [a > 0]\n  _indexes:\n    - unique: [b, s]\nchild:\n  x: int\n  y: int\n  _refs: ["(x, y) > blog.extra.(a, b) delete:cascade"]\n_groups:\n  g: {tables: [blog.extra], color: "#112233"}\n'
    const before = ok(full)
    const { yaml } = await importSchema(toDbml(before), 'dbml')
    const after = ok(yaml)
    expect(shape(after)).toEqual(shape(before))
    expect(after.groups).toMatchObject(before.groups.map((g) => ({ name: g.name, color: g.color })))
    expect(after.refs.filter((r) => r.onDelete === 'cascade')).toHaveLength(3)
  })
  const scripts: Record<string, string> = {
    postgres: "create table a(id serial primary key, n varchar(10) not null default 'x', t timestamp with time zone default now());\ncreate table b(id int primary key, a_id int not null references a(id) on delete cascade);",
    mysql: "create table a(id int auto_increment primary key, n varchar(10) not null default 'x', t timestamp null);\ncreate table b(id int primary key, a_id int not null, foreign key (a_id) references a(id) on delete cascade);",
    mssql: "create table a(id int identity(1,1) primary key, n nvarchar(10) not null default N'x', t datetimeoffset null);\ncreate table b(id int primary key, a_id int not null references a(id) on delete cascade);",
    oracle: "create table a(id number(10) generated by default as identity primary key, n varchar2(10) default 'x' not null, t timestamp with time zone);\ncreate table b(id number(10) primary key, a_id number(10) not null, constraint f foreign key (a_id) references a(id) on delete cascade);",
  }
  it.each(Object.keys(scripts))('imports %s', async (format) => {
    const { yaml } = await importSchema(scripts[format], format as SourceFormat)
    const s = ok(yaml)
    expect(s.tables.map((t) => t.name)).toEqual(['a', 'b'])
    expect(s.tables[0].columns[0]).toMatchObject({ type: 'serial', pk: true })
    expect(s.tables[0].columns[1]).toMatchObject({ type: 'varchar(10)', nullable: false, def: "'x'" })
    expect(s.refs).toMatchObject([{ op: '>', onDelete: 'cascade', from: { table: 'b' }, to: { table: 'a' } }])
  })
  it.each(Object.keys(DIALECTS) as Dialect[])('SQL exported for %s imports back with the same structure', async (d) => {
    const full = SAMPLE + '\nblog.extra:\n  _note: table note\n  a: int pk\n  b: int pk\n  s:\n    type: string = "it\'s"\n    note: column note\n  n: decimal(10,2) = -1\n  _indexes:\n    - unique: [b, s]\n    - [s, n]\nchild:\n  x: int?\n  y: int?\n  _refs: ["(x, y) > blog.extra.(a, b) delete:set-null"]\n'
    const before = ok(full)
    const { yaml } = await importSchema(toSql(before, d).sql, d)
    const after = ok(yaml)
    // these have no schemas to create, or none a key can cross, so blog.extra was exported as blog_extra
    const extraName = ['mariadb', 'sqlite', 'duckdb'].includes(d) ? 'blog_extra' : 'blog.extra'
    expect(shape(after)).toEqual(JSON.parse(JSON.stringify(shape(before)).replaceAll('blog.extra', extraName)))
    const extra = after.tables.find((x) => x.name === extraName)!
    expect(extra.note).toBe('table note')
    expect(extra.columns.find((c) => c.name === 's')).toMatchObject({ note: 'column note', def: "'it''s'" })
    expect(extra.indexes).toHaveLength(2)
    const status = after.tables.find((x) => x.name === 'posts')!.columns.find((c) => c.name === 'status')!
    expect(status.enum!.values).toEqual(['draft', 'published', 'archived'])
    // DuckDB has no referential actions
    expect(after.refs.find((r) => r.from.table === 'child')!.onDelete).toBe(d === 'duckdb' ? undefined : 'set null')
  })
  it('reads the style of dump tools', async () => {
    const pg = "SET x = 1;\nCREATE TABLE public.a (\n id integer NOT NULL,\n n character varying(5) DEFAULT 'x'::character varying\n);\nALTER TABLE ONLY public.a ALTER COLUMN id SET DEFAULT nextval('public.a_id_seq'::regclass);\nALTER TABLE ONLY public.a\n ADD CONSTRAINT a_pkey PRIMARY KEY (id);"
    expect((await importSchema(pg, 'postgres')).yaml).toContain('id: serial pk')
    const ms = "CREATE TABLE [dbo].[a](\n [id] [int] IDENTITY(1,1) NOT NULL,\n [f] [bit] NOT NULL CONSTRAINT [df] DEFAULT ((0)),\n CONSTRAINT [pk] PRIMARY KEY CLUSTERED ([id] ASC) WITH (PAD_INDEX = OFF) ON [PRIMARY]\n) ON [PRIMARY]\nGO\n"
    expect((await importSchema(ms, 'mssql')).yaml).toContain('f: bool = false')
    const my = "CREATE TABLE `a` (\n `id` int(11) NOT NULL AUTO_INCREMENT,\n `s` enum('x','y') CHARACTER SET utf8mb4 DEFAULT 'x' COMMENT 'c',\n PRIMARY KEY (`id`),\n KEY `k` (`s`)\n) ENGINE=InnoDB COMMENT='t';"
    const out = ok((await importSchema(my, 'mysql')).yaml)
    expect(out.tables[0]).toMatchObject({ note: 't', indexes: [{ name: 'k' }] })
  })
  it('multi-database mysqldump and vendor-specific CHECK', async () => {
    const my = 'USE `a`;\nCREATE TABLE `u` (`id` int NOT NULL, PRIMARY KEY (`id`));\nUSE `b`;\nCREATE TABLE `p` (`id` int NOT NULL, `u` int NOT NULL, `n` decimal(5,2) DEFAULT \'0.00\', PRIMARY KEY (`id`), KEY `f` (`u`), CONSTRAINT `f` FOREIGN KEY (`u`) REFERENCES `a`.`u` (`id`), CONSTRAINT `c` CHECK ((`n` >= 0)));'
    const s = ok((await importSchema(my, 'mysql')).yaml)
    expect(s.tables.map((t) => t.name)).toEqual(['a.u', 'b.p'])
    expect(s.refs).toHaveLength(1)
    expect(s.tables[1]).toMatchObject({ indexes: [], checks: ['(n >= 0)'] })
    expect(s.tables[1].columns[2].def).toBe('0.00')
    const pg = ok((await importSchema('create table t(p numeric, check ((p >= (0)::numeric)));', 'postgres')).yaml)
    expect(pg.tables[0].checks).toEqual(['(p >= (0))'])
  })
  it('reports a readable error for a broken source', async () => {
    await expect(importSchema('Table {', 'dbml')).rejects.toThrow(/Line/)
  })
  it('normalises type names', () => {
    expect(normalizeType('character varying(20)').type).toBe('varchar(20)')
    expect(normalizeType('NUMBER(12, 2)').type).toBe('decimal(12,2)')
    expect(normalizeType('nvarchar(MAX)').type).toBe('text')
    expect(normalizeType('int IDENTITY(1,1)').type).toBe('serial')
  })
})
