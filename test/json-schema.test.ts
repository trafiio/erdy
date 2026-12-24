import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { LOCALES, type Locale } from '../packages/core/src/i18n'
import { sample } from '@erdy/core/schema/sample'
import { parseSchema } from '@erdy/core/schema/parse'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const validate = new Ajv({ allowUnionTypes: true, strict: false }).compile(JSON.parse(read('schema/erdy.schema.json')))
const unescape = (text: string) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&')

/** The code blocks of the docs that are Erdy files. */
const examples = ['docs/index.html', 'docs/zh.html', 'docs/vi.html'].flatMap((page) =>
  [...read(page).matchAll(/<pre data-yaml><code>([\s\S]*?)<\/code><\/pre>/g)]
    .map((m, i) => ({ name: `${page} #${i + 1}`, text: unescape(m[1]) })))

describe('erdy.schema.json', () => {
  it('accepts the starter diagram and every docs example', () => {
    expect(examples.length).toBeGreaterThan(30)
    const all = [...examples, ...(Object.keys(LOCALES) as Locale[]).map((l) => ({ name: l, text: sample(l) }))]
    for (const { name, text } of all) {
      validate(parse(text))
      expect(validate.errors ?? [], name).toEqual([])
    }
  })

  it('rejects what the app rejects', () => {
    for (const text of [
      'a:\n  id: 5\n',
      'a:\n  id:\n    note: x\n',
      'a:\n  id: int\n  _indexes: id\n',
      'a:\n  id: int\n  _color: "#12"\n',
      '_types:\n  e: []\n',
      '_project:\n  colour: red\n',
      '_groups:\n  g: {color: red}\n',
    ]) {
      expect(validate(parse(text)), text).toBe(false)
      expect(parseSchema(text).errors, text).not.toEqual([])
    }
  })
})
