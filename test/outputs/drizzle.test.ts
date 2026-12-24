// The generated schema.ts files must type check, load, resolve their relations
// and, for PostgreSQL, give a migration a real server runs.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api'
import { createTableRelationsHelpers, extractTablesRelationalConfig, normalizeRelation } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { fixtures, schemaOf, valid } from './fixtures'

const root = fileURLToPath(new URL('../..', import.meta.url))
// inside the repository, so the generated imports find drizzle-orm
const dir = join(root, 'test/outputs/.generated')
const FORMATS = ['drizzle-postgres', 'drizzle-mysql'] as const
const file = (format: string, name: string) => join(dir, `${format}-${name}.ts`)

beforeAll(() => {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const format of FORMATS) for (const fixture of fixtures) writeFileSync(file(format, fixture.name), exportSchema(schemaOf(fixture), format, 'en').text)
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

it('type checks under strict mode', () => {
  const files = FORMATS.flatMap((format) => fixtures.map((f) => file(format, f.name)))
  let output = ''
  try {
    execFileSync(join(root, 'node_modules/.bin/tsc'), ['--noEmit', '--ignoreConfig', '--strict', '--skipLibCheck', '--target', 'es2022', '--module', 'esnext', '--moduleResolution', 'bundler', '--types', 'node', ...files], { cwd: dir, stdio: 'pipe' })
  } catch (e) {
    output = String((e as { stdout: Buffer }).stdout)
  }
  expect(output).toBe('')
})

describe.each(FORMATS)('%s', (format) => {
  it.each(fixtures)('$name resolves every relation', async (fixture) => {
    const module = await import(pathToFileURL(file(format, fixture.name)).href)
    const { tables, tableNamesMap } = extractTablesRelationalConfig(module, createTableRelationsHelpers)
    for (const table of Object.values(tables))
      for (const relation of Object.values(table.relations)) expect(() => normalizeRelation(tables, tableNamesMap, relation)).not.toThrow()
  })
})

describe('drizzle-postgres on a real server', () => {
  it.each(valid)('$name creates its tables', async (fixture) => {
    const module = await import(pathToFileURL(file('drizzle-postgres', fixture.name)).href)
    const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(module))
    const db = new PGlite()
    for (const statement of statements) await db.exec(statement)
    await db.close()
  })
})
