// Builds @erdy/core as it is published: JavaScript, type declarations and a
// package.json of its own in packages/core/dist. Inside the repository the
// package keeps pointing at its TypeScript sources.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = join(root, 'packages/core')
const src = join(pkg, 'src')
const out = join(pkg, 'dist')
const source = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'))
const files = (dir) => readdirSync(dir, { recursive: true })
const modules = files(src).filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))

rmSync(out, { recursive: true, force: true })

await build({
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir: out,
    target: 'es2022',
    minify: false,
    lib: { entry: modules.map((file) => join(src, file)), formats: ['es'] },
    rollupOptions: {
      external: Object.keys(source.dependencies).map((name) => new RegExp(`^${name}(/|$)`)),
      // one output file per source file, so every entry point keeps its path
      output: { preserveModules: true, preserveModulesRoot: src, entryFileNames: '[name].js' },
    },
  },
})

execFileSync('npx', ['tsc', '-p', join(pkg, 'tsconfig.build.json')], { cwd: root, stdio: 'inherit' })

// Node resolves "./x" only when the extension is written
for (const file of files(out).filter((name) => name.endsWith('.d.ts'))) {
  const path = join(out, file)
  const text = readFileSync(path, 'utf8').replace(/(from\s+|import\()(['"])(\.[^'"]*)\2(\))?/g, (whole, lead, quote, target, close = '') => {
    if (target.endsWith('.json')) return `${lead}${quote}${target}${quote}${close}${lead.startsWith('from') ? " with { type: 'json' }" : ''}`
    const full = resolve(dirname(path), target)
    const suffix = existsSync(`${full}.d.ts`) ? '.js' : '/index.js'
    return `${lead}${quote}${target}${suffix}${quote}${close}`
  })
  writeFileSync(path, text)
}
// the declarations read the message keys from the locale files
cpSync(join(src, 'i18n/locales'), join(out, 'i18n/locales'), { recursive: true, filter: (from) => !from.endsWith('.js') })

const entry = (path) => ({ types: `./${path}.d.ts`, default: `./${path}.js` })
const { private: _private, exports: _exports, ...published } = source
writeFileSync(join(out, 'package.json'), `${JSON.stringify({
  ...published,
  engines: { node: '>=20' },
  exports: { './convert': entry('convert/index'), './i18n': entry('i18n/index'), './*': entry('*') },
}, null, 2)}\n`)
for (const name of ['README.md', 'LICENSE', 'NOTICE']) cpSync(join(pkg, name), join(out, name))
