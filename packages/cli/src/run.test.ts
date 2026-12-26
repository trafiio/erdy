import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import en from './locales/en.json'
import vi from './locales/vi.json'
import zh from './locales/zh.json'
import { run } from './run'

async function cli(argv: string[], files: Record<string, string>) {
  const out: string[] = [], err: string[] = [], written: Record<string, string> = {}
  const code = await run(argv, {
    read: (path) => files[path] ?? null,
    write: (path, text) => void (written[path] = text),
    out: (text) => out.push(text),
    err: (text) => err.push(text),
    languages: ['en'],
  })
  return { code, out: out.join('\n'), err: err.join('\n'), written }
}

const project = {
  'db/erdy.yml': '_project: {name: Shop}\n_include: [modules/auth.yml, modules/blog.yml]\n',
  'db/modules/auth.yml': '_project: {name: ignored}\n_types:\n  status: [on, off]\nusers:\n  id: int pk\n  state: status\n',
  'db/modules/blog.yml': '_include: auth.yml\nposts:\n  id: int pk\n  author_id: int > users.id\n  state: status\n',
}

describe('erdy check', () => {
  it('merges included files, each read once', async () => {
    expect((await cli(['check', 'db/erdy.yml'], project))).toMatchObject({ code: 0, out: 'No errors: 2 tables, 1 relations, 3 files' })
  })

  it('points at the file and line of each problem', async () => {
    const files = { ...project, 'db/modules/blog.yml': 'posts:\n  id: int pk\n  author_id: int > nobody.id\nusers:\n  id: int\n' }
    const { code, err } = (await cli(['check', 'db/erdy.yml'], files))
    expect(code).toBe(1)
    expect(err).toContain('db/modules/blog.yml:4: Table "users" is already defined in db/modules/auth.yml')
    expect(err).toContain('db/modules/blog.yml:3: Table "nobody" does not exist')
  })

  it.each([
    ['_include: gone.yml\n', 'a.yml:1: Cannot read "gone.yml"'],
    ['_include: a.yml\n', '"a.yml" includes itself'],
    ['_include: /etc/passwd\n', '_include takes a relative path'],
    ['t:\n  id: [\n', 'a.yml:3: YAML'],
  ])('rejects %j', async (text, message) => {
    const { code, err } = (await cli(['check', 'a.yml'], { 'a.yml': text }))
    expect(code).toBe(1)
    expect(err).toContain(message)
  })

  it('reports usage mistakes with code 2', async () => {
    expect((await cli([], {})).code).toBe(2)
    expect((await cli(['draw', 'a.yml'], {})).code).toBe(2)
    expect((await cli(['check'], {})).code).toBe(2)
    expect((await cli(['check', 'a.yml'], {})).err).toBe('Cannot read "a.yml"')
    expect((await cli(['export', 'db/erdy.yml', '--format', 'xml'], project)).err).toContain('prisma-postgres')
  })
})

describe('erdy export', () => {
  it('writes the merged schema to the screen or a file', async () => {
    expect((await cli(['export', 'db/erdy.yml', '-f', 'postgres'], project)).out).toContain('CREATE TABLE "posts"')
    const { code, written, out } = (await cli(['export', 'db/erdy.yml', '-f', 'prisma-postgres', '-o', 'out/schema.prisma'], project))
    expect([code, out]).toEqual([0, ''])
    expect(written['out/schema.prisma']).toContain('// Shop')
  })

  it('writes nothing when the schema has errors', async () => {
    const { code, out, written } = (await cli(['export', 'a.yml', '-f', 'mysql', '-o', 'x.sql'], { 'a.yml': 't:\n  id: int > no.id\n' }))
    expect([code, out, written]).toEqual([1, '', {}])
  })
})

it('has the same messages in every language', async () => {
  expect(Object.keys(zh)).toEqual(Object.keys(en))
  expect(Object.keys(vi)).toEqual(Object.keys(en))
})

it('runs on the example project', async () => {
  const read = (path: string) => readFileSync(fileURLToPath(new URL(`../example/${path}`, import.meta.url)), 'utf8')
  const files = Object.fromEntries(['erdy.yml', 'modules/auth.yml', 'modules/blog.yml'].map((path) => [path, read(path)]))
  expect((await cli(['check', 'erdy.yml'], files))).toMatchObject({ code: 0, err: '' })
})

describe('erdy export to every format', () => {
  it.each(['postgres', 'mysql', 'mariadb', 'sqlite', 'duckdb', 'oracle', 'mssql', 'dbml', 'prisma-postgres', 'prisma-mysql', 'prisma-mssql', 'drizzle-postgres', 'drizzle-mysql'])('%s', async (format) => {
    const { code, out, err } = (await cli(['export', 'db/erdy.yml', '--format', format], project))
    expect(code).toBe(0)
    expect(err.split('\n').filter((l) => l && !l.startsWith('warning:'))).toEqual([])
    expect(out).toContain('users')
    expect(out).toContain('posts')
  })
})

describe('erdy wrong usage', () => {
  it.each([
    [['export', 'db/erdy.yml']],
    [['export', 'db/erdy.yml', '--format', 'nope']],
    [['check']],
    [['check', 'gone.yml']],
    [['nope']],
    [['check', 'db/erdy.yml', '--nope']],
  ])('%j exits with 2 and writes nothing', async (argv) => {
    const { code, err, written } = await cli(argv, project)
    expect(code).toBe(2)
    expect(err).not.toBe('')
    expect(written).toEqual({})
  })
})

describe('erdy import', () => {
  const files = { 'dump.sql': 'CREATE TABLE users (id int PRIMARY KEY, email text);\nCREATE VIEW v AS SELECT 1;\n' }

  it('writes a schema file from a SQL dump', async () => {
    const { code, written, err } = await cli(['import', 'dump.sql', '-f', 'postgres', '-o', 'erdy.yml'], files)
    expect(code).toBe(0)
    expect(written['erdy.yml']).toContain('users:')
    expect(err).toContain('warning: Skipped VIEW')
  })

  it('reads DBML', async () => {
    expect((await cli(['import', 'a.dbml', '-f', 'dbml'], { 'a.dbml': 'Table t {\n  id int [pk]\n}\n' })).out).toContain('id: int pk')
  })

  it('rejects a file without tables', async () => {
    expect(await cli(['import', 'a.sql', '-f', 'mysql'], { 'a.sql': 'SELECT 1;' })).toMatchObject({ code: 1, err: 'a.sql: No tables found' })
  })

  it('asks for the source format', async () => {
    expect(await cli(['import', 'dump.sql'], files)).toMatchObject({ code: 2 })
  })
})

describe('erdy diff', () => {
  const files = { 'a.yml': 't:\n  id: int pk\n', 'b.yml': 't:\n  id: bigint pk\n  name: string\n' }

  it('lists what changed', async () => {
    expect(await cli(['diff', 'a.yml', 'b.yml'], files)).toMatchObject({ code: 0, out: '~ column t.id: type int → bigint\n+ column t.name' })
  })

  it('prints values as written, one line for each change', async () => {
    const texts = { 'a.yml': 't:\n  a: string\n', 'b.yml': 't:\n  a:\n    type: string = no\n    note: "one\\ntwo"\n' }
    expect((await cli(['diff', 'a.yml', 'b.yml', '--lang', 'vi'], texts)).out).toBe('~ cột t.a: mặc định ∅ → no; ghi chú ∅ → one\\ntwo')
  })

  it('says when nothing did', async () => {
    expect((await cli(['diff', 'a.yml', 'a.yml'], files)).out).toBe('No changes')
  })

  it('compares projects of several files', async () => {
    expect((await cli(['diff', 'db/erdy.yml', 'db/erdy.yml'], project)).code).toBe(0)
  })

  it('needs two readable, valid files', async () => {
    expect((await cli(['diff', 'a.yml'], files)).code).toBe(2)
    expect((await cli(['diff', 'a.yml', 'gone.yml'], files)).code).toBe(2)
    expect(await cli(['diff', 'a.yml', 'bad.yml'], { ...files, 'bad.yml': 't:\n  id: [\n' })).toMatchObject({ code: 1, out: '' })
  })
})

describe('erdy rename', () => {
  it('renames a table across included files and writes only those that change', async () => {
    const { code, out, written } = await cli(['rename', 'db/erdy.yml', '--table', 'users', '--to', 'accounts'], project)
    expect(code).toBe(0)
    expect(out).toBe('Renamed "users" to "accounts": 2 places in 2 files')
    expect(written['db/modules/auth.yml']).toContain('accounts:\n')
    expect(written['db/modules/blog.yml']).toContain('int > accounts.id')
    expect(Object.keys(written)).toHaveLength(2)
  })

  it('writes nothing when the name is taken or the table is missing', async () => {
    for (const [from, to] of [['users', 'posts'], ['nope', 'x']])
      expect(await cli(['rename', 'db/erdy.yml', '-t', from, '--to', to], project)).toMatchObject({ code: 1, written: {} })
    for (const args of [['-t', 'users'], ['--to', 'x'], ['users', 'x']])
      expect((await cli(['rename', 'db/erdy.yml', ...args], project)).code).toBe(2)
  })
})

describe('erdy check, relations a database would refuse', () => {
  it('warns and still succeeds', async () => {
    const { code, err } = await cli(['check', 'a.yml'], { 'a.yml': 'p:\n  id: int pk\nc:\n  a: string > p.id\n' })
    expect(code).toBe(0)
    expect(err).toContain('warning: c.a (string) refers to p.id (int)')
  })
})

describe('erdy export, what was left out', () => {
  it('is listed on top of the script as well as on stderr', async () => {
    const { code, err, written } = await cli(['export', 'a.yml', '-f', 'mysql', '-o', 'a.sql'], { 'a.yml': 'p:\n  id: int pk\nc:\n  a: string > p.id\n' })
    expect(code).toBe(0)
    expect(written['a.sql']).toMatch(/^-- Note: c\(a\): MySQL cannot relate/)
    expect(err).toContain('warning: c(a): MySQL cannot relate')
  })
})
