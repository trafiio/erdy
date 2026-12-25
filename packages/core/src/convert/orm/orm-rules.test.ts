import { exportSchema } from '../../../../../test/english'
import { describe, expect, it } from 'vitest'
import { type ExportFormat } from '..'
import { parseSchema } from '../../schema/parse'

const code = (yaml: string, format: ExportFormat) => exportSchema(parseSchema(yaml), format).text

describe('Prisma names', () => {
  it.each(['class', 'String', 'new', 'PrismaClient'])('renames a table called %s and maps it back', (name) => {
    const out = code(`${name}:\n  id: int pk\n`, 'prisma-postgres')
    expect(out).not.toContain(`model ${name} {`)
    expect(out).toContain(`@@map("${name}")`)
  })
})

describe('Drizzle circular references', () => {
  const circle = 'a:\n  id: int pk\n  b_id: int? > b.id\nb:\n  id: int pk\n  a_id: int? > a.id\n'

  it.each([
    ['drizzle-postgres', 'PgTableExtraConfigValue'],
    ['drizzle-mysql', 'MySqlTableExtraConfigValue'],
  ] as const)('%s writes the type TypeScript cannot infer', (format, type) => {
    const out = code(circle, format)
    expect(out).toContain(`(table): ${type}[] => [`)
    expect(out).toMatch(new RegExp(`type ${type}`))
  })

  it('adds no type without a circle, or for a table that refers to itself', () => {
    expect(code('a:\n  id: int pk\n  parent: int? > a.id\nb:\n  a_id: int > a.id\n', 'drizzle-postgres')).not.toContain('ExtraConfigValue')
  })
})
