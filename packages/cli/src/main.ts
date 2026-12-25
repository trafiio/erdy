import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { run } from './run'

const { LC_ALL, LC_MESSAGES, LANG } = process.env

process.exitCode = await run(process.argv.slice(2), {
  read: (path) => {
    try {
      return readFileSync(path, 'utf8')
    } catch {
      return null
    }
  },
  write: (path, text) => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  },
  out: (text) => console.log(text),
  err: (text) => console.error(text),
  // vi_VN.UTF-8 -> vi
  languages: [LC_ALL, LC_MESSAGES, LANG].flatMap((value) => value?.split(/[_.]/)[0] || []),
})
