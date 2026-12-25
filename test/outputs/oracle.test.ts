// The Oracle script must run on a real server, given in ORACLE_URL as
// password@host:port/service; it connects as SYSTEM.
import oracledb from 'oracledb'
import { describe, expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { parseSchema } from '../../packages/core/src/schema/parse'
import { valid } from './fixtures'

const url = process.env.ORACLE_URL

it('has a server in CI', () => {
  if (process.env.CI) expect(url).toBeTruthy()
})

/** One statement at a time, without the ";" that SQL*Plus adds. */
const statements = (script: string) =>
  script.split('\n').filter((line) => !line.startsWith('--')).join('\n').split(/;[ \t]*(?=\n|$)/).map((s) => s.trim()).filter(Boolean)

describe.skipIf(!url)('oracle', () => {
  // users are shared by the whole server, so one fixture at a time
  it.each(valid)('$name runs', async ({ text }) => {
    const [password, connectString] = url!.split('@')
    const db = await oracledb.getConnection({ user: 'system', password, connectString })
    const schema = parseSchema(text)
    // a schema is a user; the script leaves creating it to the reader
    const users = ['ERDY', ...new Set(schema.tables.map((t) => t.name).filter((n) => n.includes('.')).map((n) => n.split('.')[0]))]
    const drop = async () => {
      for (const user of users) await db.execute(`DROP USER ${user} CASCADE`).catch(() => {})
    }
    try {
      await drop()
      for (const user of users) await db.execute(`CREATE USER ${user} IDENTIFIED BY "Erdy_test_1" QUOTA UNLIMITED ON users`)
      await db.execute('ALTER SESSION SET CURRENT_SCHEMA = ERDY')
      for (const statement of statements(exportSchema(schema, 'oracle', 'en').text))
        await db.execute(statement).catch((e: Error) => { throw new Error(`${e.message}\n${statement}`) })
      await drop()
    } finally {
      await db.close()
    }
  })
})
