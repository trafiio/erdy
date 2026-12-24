// The MariaDB script must run on a real server, given in MARIADB_URL, e.g.
// mariadb://erdy:erdy@127.0.0.1:3306
import { createConnection } from 'mariadb'
import { describe, expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { schemaOf, valid } from './fixtures'
import { expectSameStructure } from './read-back'

const url = process.env.MARIADB_URL

it('has a server in CI', () => {
  if (process.env.CI) expect(url).toBeTruthy()
})

describe.skipIf(!url)('mariadb', () => {
  it.each(valid.map((fixture, i) => ({ ...fixture, database: `erdy_${i}` })))('$name runs and imports from SHOW CREATE TABLE', async ({ database, ...fixture }) => {
    const db = await createConnection({ ...connection(url!), multipleStatements: true })
    try {
      await db.query(`DROP DATABASE IF EXISTS ${database}`)
      await db.query(`CREATE DATABASE ${database}`)
      await db.query(`USE ${database}`)
      const script = exportSchema(schemaOf(fixture), 'mariadb', 'en').text
      await db.query(script)
      const tables: string[] = []
      for (const row of await db.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")) {
        const [shown] = await db.query(`SHOW CREATE TABLE \`${Object.values(row)[0]}\``)
        tables.push(`${shown['Create Table']};`)
      }
      await expectSameStructure(tables.join('\n'), script, 'mariadb')
    } finally {
      await db.end()
    }
  })
})

function connection(address: string) {
  const { hostname, port, username, password } = new URL(address)
  return { host: hostname, port: Number(port || 3306), user: username, password }
}
