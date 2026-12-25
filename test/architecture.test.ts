// @erdy/core is pure; the command line only adds Node around it.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const core = fileURLToPath(new URL('../packages/core/src', import.meta.url))
const cli = fileURLToPath(new URL('../packages/cli/src', import.meta.url))
const sources = (root: string) => (readdirSync(root, { recursive: true }) as string[])
  .filter((f) => /\.ts$/.test(f) && !f.includes('.test.'))
  .map((f) => join(root, f))
const imports = (file: string) => [...readFileSync(file, 'utf8').matchAll(/(?:from\s+|(?<!')\bimport\s*\(?\s*)'([^']+)'/g)].map((m) => m[1])

describe('architecture', () => {
  it('names files and folders in kebab-case', () => {
    const names = [core, cli].flatMap((root) => readdirSync(root, { recursive: true }) as string[])
    expect(names.filter((name) => /[A-Z_]/.test(name))).toEqual([])
  })

  it('core only uses itself and its dependencies', () => {
    const files = sources(core)
    expect(files.length).toBeGreaterThan(20)
    const outside = files.flatMap((file) => imports(file)
      .filter((path) => (path.startsWith('.') ? relative(core, resolve(dirname(file), path)).startsWith('..') : !/^(yaml|@dbml\/parse)$/.test(path)))
      .map((path) => `${relative(core, file)} -> ${path}`))
    expect(outside).toEqual([])
  })

  it('the command line only uses the package and Node', () => {
    const used = sources(cli).flatMap(imports)
    expect(used.filter((path) => !/^(\.\/|\.\.\/package\.json|node:|@erdy\/core\/)/.test(path))).toEqual([])
  })

  it('keeps database differences in the converter subclasses', () => {
    const shared = ['sql-converter', 'sql-reader', 'tokenize'].map((name) => readFileSync(join(core, `convert/sql/${name}.ts`), 'utf8'))
    expect(shared.filter((code) => /['"](postgres|mysql|oracle|mssql)['"]/.test(code))).toEqual([])
  })
})
