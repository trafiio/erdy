// The SQL Server script must run on a real server, given in MSSQL_URL, e.g.
// Server=127.0.0.1;User Id=sa;Password=...;TrustServerCertificate=true
import sql from 'mssql'
import { describe, expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { parseSchema } from '../../packages/core/src/schema/parse'
import { valid } from './fixtures'

const url = process.env.MSSQL_URL

it('has a server in CI', () => {
  if (process.env.CI) expect(url).toBeTruthy()
})

const query = async (database: string, text: string) => {
  const pool = await new sql.ConnectionPool(`${url};Database=${database}`).connect()
  try {
    await pool.request().batch(text)
  } finally {
    await pool.close()
  }
}

describe.skipIf(!url)('sql server', () => {
  it.each(valid.map((f, i) => ({ ...f, database: `erdy_${i}` })))('$name runs', async ({ text, database }) => {
    await query('master', `DROP DATABASE IF EXISTS ${database}; CREATE DATABASE ${database};`)
    await query(database, exportSchema(parseSchema(text), 'mssql', 'en').text)
    await query('master', `DROP DATABASE ${database};`)
  })
})
