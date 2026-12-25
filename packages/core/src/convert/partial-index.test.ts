import { exportSchema, importSchema } from '../../../../test/english'
import { describe, expect, it } from 'vitest'
import { type ExportFormat } from '.'
import { parseSchema } from '../schema/parse'

const yaml = `users:
  id: int pk
  email: string
  deleted_at: datetime?
  _indexes:
    - unique: [email]
      where: deleted_at IS NULL
`
const schema = parseSchema(yaml)
const run = (format: ExportFormat) => exportSchema(schema, format)

describe('partial index', () => {
  it('is read without making the column unique', () => {
    expect(schema.errors).toEqual([])
    expect(schema.tables[0].indexes[0]).toMatchObject({ unique: true, where: 'deleted_at IS NULL' })
  })

  it.each(['postgres', 'sqlite', 'mssql'] as const)('writes the condition for %s', (format) => {
    const { text, warnings } = run(format)
    expect(text).toMatch(/CREATE UNIQUE INDEX .* WHERE deleted_at IS NULL;/)
    expect(text).not.toMatch(/CONSTRAINT .* UNIQUE/)
    expect(warnings).toEqual([])
  })

  it.each(['mysql', 'mariadb', 'oracle', 'duckdb', 'dbml', 'prisma-postgres', 'drizzle-mysql'] as const)('leaves a unique one out for %s and says so', (format) => {
    const { text, warnings } = run(format)
    expect(text).not.toMatch(/UNIQUE INDEX|@@unique|uniqueIndex\(|\[unique/)
    expect(warnings.join()).toContain('no partial index')
  })

  it('writes the condition for Drizzle', () => {
    expect(run('drizzle-postgres').text).toContain('.where(sql`deleted_at IS NULL`)')
  })

  it.each(['postgres', 'sqlite', 'mssql'] as const)('survives a round trip through %s', async (format) => {
    const { yaml: back } = await importSchema(run(format).text, format)
    expect(parseSchema(back).tables[0].indexes).toMatchObject([{ columns: ['email'], unique: true, where: 'deleted_at IS NULL' }])
    expect(parseSchema(back).tables[0].columns[1].unique).toBe(false)
  })

  it('reads what pg_dump writes', async () => {
    const { yaml: back } = await importSchema(`CREATE TABLE public.users (id integer NOT NULL, email text, deleted_at timestamp);
CREATE UNIQUE INDEX u ON public.users USING btree (email) WHERE (deleted_at IS NULL);
CREATE VIEW v AS SELECT 1;
CREATE TRIGGER t BEFORE INSERT ON public.users FOR EACH ROW EXECUTE FUNCTION f();`, 'postgres')
    expect(back).toContain('where: deleted_at IS NULL')
    expect(back).not.toContain('email: text? unique')
  })

  it('keeps a unique column that only skips NULL keys', async () => {
    const { yaml: back } = await importSchema('CREATE TABLE t (a int);\nCREATE UNIQUE INDEX u ON t (a) WHERE a IS NOT NULL;', 'mssql')
    expect(back).toContain('unique')
    expect(back).not.toContain('where')
  })

  it('says which objects it skipped', async () => {
    const { warnings } = await importSchema('CREATE TABLE t (a int);\nCREATE VIEW v AS SELECT 1;\nCREATE DEFINER=`r`@`%` TRIGGER x BEFORE INSERT ON t FOR EACH ROW SET @a = 1;', 'mysql')
    expect(warnings).toEqual(expect.arrayContaining(['Skipped VIEW: not part of a diagram', 'Skipped TRIGGER: not part of a diagram']))
  })
})

describe('a script without ";"', () => {
  it('does not take the next statement into the condition', async () => {
    const { yaml } = await importSchema('CREATE TABLE t (a int, b int)\nCREATE NONCLUSTERED INDEX i ON t (a)\nWHERE b = 1\nINSERT INTO t VALUES (1, 1)\n', 'mssql')
    expect(parseSchema(yaml).tables[0].indexes[0].where).toBe('b = 1')
  })
})

describe('names inside SQL', () => {
  const names = parseSchema('t:\n  id: int pk\n  order: int\n  deletedAt: datetime?\n  _checks:\n    - order > 0 AND deletedAt IS NULL\n')

  it.each([['postgres', '"order" > 0 AND "deletedAt"'], ['mysql', '`order` > 0 AND `deletedAt`'], ['mssql', '[order] > 0 AND [deletedAt]'], ['drizzle-mysql', '`order` > 0 AND `deletedAt`']] as const)(
    'are quoted for %s', (format, expected) => {
      const { text } = exportSchema(names, format)
      expect(text.replaceAll('\\`', '`')).toContain(expected)
    })
})
