// The generated schema.prisma files must pass the real Prisma validator.
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterAll, describe, expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { fixtures, schemaOf } from './fixtures'

const run = promisify(execFile)
const prisma = fileURLToPath(new URL('../../node_modules/.bin/prisma7', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'erdy-prisma-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function validate(name: string, text: string) {
  const file = join(dir, `${name}.prisma`)
  writeFileSync(file, text)
  const env = { ...process.env, DO_NOT_TRACK: '1', PRISMA_DISABLE_TELEMETRY: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' }
  return run(prisma, ['validate', '--schema', file], { env }).then(() => '', (e) => `${e.stdout}${e.stderr}`)
}

describe.each(['prisma-postgres', 'prisma-mysql', 'prisma-mssql'] as const)('%s', (format) => {
  it.concurrent.each(fixtures)('$name is valid', async (fixture) => {
    expect(await validate(`${format}-${fixture.name}`, exportSchema(schemaOf(fixture), format, 'en').text)).toBe('')
  })
})
