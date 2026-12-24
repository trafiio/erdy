// The MySQL script must run on a real server, given in MYSQL_URL, e.g.
// mariadb://root:erdy@127.0.0.1:3306
import { createConnection, type Connection } from 'mariadb'
import { describe, expect, it } from 'vitest'
import { exportSchema } from '../../packages/core/src/convert'
import { parseSchema } from '../../packages/core/src/schema/parse'
import { valid } from './fixtures'

const url = process.env.MYSQL_URL

const linked = (child: string, parent: string) => `${parent}:\n  id: int pk\n${child}:\n  id: int pk\n  ref: int > ${parent}.id\n`
// An index on a JSON column is written as asked, with a warning, and MySQL refuses it.
const indexesJson = (text: string) => exportSchema(parseSchema(text), 'mysql', 'en').warnings.some((w) => w.includes('cannot be used as a key'))
const complete = valid.find((f) => f.name === 'complete')!

const cases = [
  ...valid.filter((f) => !indexesJson(f.text)),
  { name: 'complete without the JSON index', text: complete.text.replace(/^.*columns: \[meta\].*\n/m, '') },
  { name: 'schema to none', text: linked('auth.sessions', 'users') },
  { name: 'none to schema', text: linked('posts', 'auth.users') },
  { name: 'within a schema', text: linked('auth.sessions', 'auth.users') },
  { name: 'between schemas', text: linked('blog.posts', 'auth.users') },
]

it('has a server in CI', () => {
  if (process.env.CI) expect(url).toBeTruthy()
})

/** Every database the server did not come with. */
async function clean(db: Connection) {
  const rows: { name: string }[] = await db.query(
    "SELECT schema_name AS name FROM information_schema.schemata WHERE schema_name NOT IN ('mysql', 'sys', 'information_schema', 'performance_schema')")
  await db.query('SET FOREIGN_KEY_CHECKS = 0')
  for (const { name } of rows) await db.query(`DROP DATABASE \`${name}\``)
  await db.query('SET FOREIGN_KEY_CHECKS = 1')
}

describe.skipIf(!url)('mysql', () => {
  it.each(cases)('$name runs', async (fixture) => {
    const { hostname, port, username, password } = new URL(url!)
    const db = await createConnection({
      host: hostname, port: Number(port || 3306), user: username, password, multipleStatements: true, allowPublicKeyRetrieval: true,
    })
    try {
      await clean(db)
      await db.query('CREATE DATABASE app')
      await db.query('USE app')
      await db.query(exportSchema(parseSchema(fixture.text), 'mysql', 'en').text)
    } finally {
      await db.end()
    }
  })
})
