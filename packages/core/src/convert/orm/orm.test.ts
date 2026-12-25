import { exportSchema } from '../../../../../test/english'
import { describe, expect, it } from 'vitest'
import { EXPORT_FORMATS, type ExportFormat } from '..'
import { parseSchema } from '../../schema/parse'

const schema = parseSchema(`_types:
  status: [draft, "in review"]
users:
  id: serial pk
  email: varchar(120) unique
  state: status = draft
  _indexes:
    - [lower(email)]
posts:
  id: int pk
  author_id: int > users.id delete:cascade
  editor: int? > users.id delete:set-null
  note: text?
  _indexes:
    - [note]
profiles:
  id: int pk
  user_id: int - users.id
auth.logs:
  at: datetime = now()
`)
const out = (format: ExportFormat) => exportSchema(schema, format)
const formats = (Object.keys(EXPORT_FORMATS) as ExportFormat[]).filter((f) => /prisma|drizzle/.test(f))

describe('ORM export', () => {
  it('offers Prisma and Drizzle per database', () => {
    expect(formats.map((f) => EXPORT_FORMATS[f])).toEqual([
      'Prisma (PostgreSQL)', 'Prisma (MySQL)', 'Prisma (SQL Server)', 'Drizzle (PostgreSQL)', 'Drizzle (MySQL)',
    ])
    expect(formats.map((f) => out(f).filename)).toEqual(['schema.prisma', 'schema.prisma', 'schema.prisma', 'schema.ts', 'schema.ts'])
  })

  it('writes Prisma models, enums and both ends of each relation', () => {
    const { text, warnings } = out('prisma-postgres')
    expect(text).toContain('enum status {\n  draft\n  in_review @map("in review")')
    expect(text).toMatch(/state +status +@default\(draft\)/)
    expect(text).toMatch(/author +users +@relation\("fk_posts_author_id", fields: \[author_id\], references: \[id\], onDelete: Cascade, onUpdate: NoAction/)
    expect(text).toMatch(/editor_users +users\? .*onDelete: SetNull/)
    expect(text).toMatch(/posts_editor +posts\[\] +@relation\("fk_posts_editor"\)/)
    expect(text).toMatch(/profiles +profiles\? +@relation/)
    expect(text).toContain('schemas  = ["public", "auth"]')
    expect(text).toContain('@@ignore')
    expect(warnings.join('\n')).toContain('expression')
    expect(warnings.join('\n')).not.toContain('unknown type')
  })

  it('follows the rules of each database in Prisma', () => {
    expect(out('prisma-mysql').text).not.toContain('@@schema')
    expect(out('prisma-mysql').text).toContain('model auth_logs')
    const mssql = out('prisma-mssql')
    expect(mssql.text).not.toContain('enum status')
    expect(mssql.text).not.toContain('@@index([note]')
  })

  it('writes Drizzle tables, foreign keys and relations', () => {
    const { text } = out('drizzle-postgres')
    expect(text).toContain("export const status_enum = pgEnum('status', ['draft', 'in review'])")
    expect(text).toContain("email: varchar('email', { length: 120 }).notNull(),")
    expect(text).toContain("foreignKey({ name: 'fk_posts_author_id', columns: [table.author_id], foreignColumns: [users.id] }).onDelete('cascade'),")
    expect(text).toContain("index('idx_users_lower_email_').on(sql`(lower(email))`)")
    expect(text).toContain("export const auth_schema = pgSchema('auth')")
    expect(text).toContain('profiles: one(profiles),')
    expect(out('drizzle-mysql').text).toContain("mysqlEnum('state', ['draft', 'in review'])")
  })
})
