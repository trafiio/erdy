// Times parsing, SQL export and import, diff and rename on generated schemas.
// Usage: npm run bench [tables...]
import { createServer } from 'vite'

const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true } })
const load = (path) => server.ssrLoadModule(`/packages/core/src/${path}`)
const { parseSchema } = await load('schema/parse.ts')
const { exportSchema, importSchema } = await load('convert/index.ts')
const { diffSchemas } = await load('schema/diff.ts')
const { renameTable } = await load('schema/rename.ts')

/** Tables of eight columns, each referring to two earlier ones. */
const schema = (count) => Array.from({ length: count }, (_, i) => [
  `table_${i}:`,
  '  id: serial pk',
  '  code: varchar(32) unique',
  '  name: string',
  '  amount: decimal(12,2) = 0',
  '  made: datetime = now()',
  '  note: text?',
  i ? `  first_id: int > table_${i - 1}.id` : '  first_id: int?',
  i > 1 ? `  second_id: int? > table_${i >> 1}.id delete:set-null` : '  second_id: int?',
].join('\n')).join('\n')

async function time(run) {
  await run() // the first run pays for compiling
  const start = performance.now()
  for (let i = 0; i < 3; i++) await run()
  return Math.round((performance.now() - start) / 3)
}

const sizes = process.argv.slice(2).map(Number)
const rows = []
for (const tables of sizes.length ? sizes : [500, 1000, 2000]) {
  const text = schema(tables)
  const parsed = parseSchema(text)
  const sql = exportSchema(parsed, 'postgres', 'en').text
  rows.push({
    tables,
    'parse ms': await time(() => parseSchema(text)),
    'export ms': await time(() => exportSchema(parsed, 'postgres', 'en')),
    'import ms': await time(() => importSchema(sql, 'postgres')),
    'diff ms': await time(() => diffSchemas(parsed, parsed)),
    'rename ms': await time(() => renameTable([{ name: 'erdy.yml', text }], 'table_0', 'renamed')),
  })
}
console.table(rows)
await server.close()
