import { readFileSync } from 'node:fs'
import { LOCALES, type Locale } from '../../packages/core/src/i18n'
import { parseSchema } from '../../packages/core/src/schema/parse'
import { sample } from '../../packages/core/src/schema/sample'

export interface Fixture {
  name: string
  text: string
}

const unescape = (text: string) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&')
const docs = [...readFileSync(new URL('../../docs/index.html', import.meta.url), 'utf8').matchAll(/<pre data-yaml><code>([\s\S]*?)<\/code><\/pre>/g)]
  .map((m, i) => ({ name: `docs-${i + 1}`, text: unescape(m[1]) }))

/** Everything a real database accepts: the kinds of column and relation there are. */
const complete: Fixture = {
  name: 'complete',
  text: `_project: {name: Shop, note: "two\\nlines"}
_types:
  status: [draft, "in review", "2nd", done]
  money: decimal(12,2)
users:
  _note: People's table
  id: serial pk
  email: varchar(120) unique
  name: {type: "string?", note: "full */ name, with \`backticks\` and \${x}"}
  state: status = draft
  second: status = "in review"
  balance: money = 0
  active: bool = true
  count: bigint = 10
  ratio: float = 1.5
  born: date = '2020-01-01'
  made: datetime = now()
  seen: timestamptz? = now()
  at: time?
  uid: uuid = uuid()
  meta: jsonb = '{}'
  blob: blob?
  tags: string[]
  states: status[]?
  bio: text = 'it''s'
  text: text?
  _indexes:
    - [name, state]
    - unique: [name, born]
    - {columns: [lower(email)], type: btree}
    - {columns: [meta], type: gin}
    - {columns: [name], type: hash}
  _checks: ["balance >= 0"]
  _records:
    - {id: 1, email: "o'neil@x.io", tags: [a, b]}
posts:
  id: int pk
  author_id: int > users.id delete:cascade update:cascade
  editor: int? > users.id delete:set-null
  reviewer: int > users.id delete:restrict
  parent_id: int? > posts.id delete:set-default
  "post title": string
profiles:
  id: int pk
  user_id: int - users.id delete:cascade
auth.sessions:
  token: char(64) pk
  user_id: int > users.id delete:cascade
  other: int
  again: int
  _refs: ["(other, again) > auth.pairs.(a, b)"]
auth.pairs:
  a: int pk
  b: int pk
tags:
  id: int pk
  posts: int
"order items":
  "line no": int pk
  tag_id: int > tags.id
index:
  id: int pk
  user: int? > users.id
logs:
  at: datetime = now()
departments:
  id: int pk
  manager_id: int? > employees.id
employees:
  id: int pk
  department_id: int > departments.id
`,
}

/** Input that no database takes as is; the exporters still have to write valid code. */
const awkward: Fixture = {
  name: 'awkward',
  text: `_types:
  "kind": [a-b, a_b, "ü", "1"]
"đơn hàng":
  "mã": int pk
  kind: kind
  odd: geography?
"a-b":
  id: int pk
a_b:
  id: int pk
  other: int > a-b.id
class:
  id: int pk
  default: string?
String:
  id: int pk
  sql: int? > class.id
big:
  id: bigint pk
small:
  id: int pk
  wrong: int > big.id
  loose: int > class.default
keyless:
  note: string
  link: int > class.id
left:
  id: int pk
  self: int <> left.id
posts:
  id: int pk
labels:
  id: int pk
  post: int <> posts.id
loop_a:
  id: int pk
  b: int? > loop_b.id delete:cascade
loop_b:
  id: int pk
  a: int? > loop_a.id delete:cascade
empty:
`,
}

/** Keys and types that databases are particular about; every script still has to run. */
const keys: Fixture = {
  name: 'keys',
  text: `by_text:
  id: text pk
  code: text unique
  tags: json
  body: text
  _indexes:
    - [body]
    - [tags]
refs_text:
  id: int pk
  parent: text > by_text.id
  code: text > by_text.code
pairs:
  a: int
  b: int
  _indexes:
    - unique: [a, b]
turned:
  id: int pk
  x: int
  y: int
  _refs: ["(y, x) > pairs.(b, a)"]
loose:
  id: int pk
  n: int
  wrong: string > by_text.body
  other: int > loose.n
vendor:
  id: serial_unsigned pk
  a: tinyint
  b: tinyint_unsigned = 0
  c: smallint_unsigned
  d: int_unsigned
  e: bigint_unsigned
  f: varbinary(16) unique
  g: datetime(3) = now()
  h: timestamptz(3)? = now()
  i: time(3)?
  j: datetime(7)?
  k: decimal(10,2) = 0
child:
  id: bigserial_unsigned pk
  vendor: int_unsigned > vendor.id
`,
}

const samples = (Object.keys(LOCALES) as Locale[]).map((locale) => ({ name: `sample-${locale}`, text: sample(locale) }))

/** Tables and enums named after words of JavaScript, Prisma and Drizzle. */
const words = ('async await break case catch class const continue debugger default delete do else enum export extends false finally for function '
  + 'if implements import in instanceof interface let new null package private protected public return super switch this throw true try typeof '
  + 'var void while with yield table sql index text integer unique check relations one many string int json bytes type view model').split(' ')
const reserved: Fixture = {
  name: 'reserved',
  text: [
    '_types:',
    ...words.map((w) => `  ${w}_kind: ["${w}", other]`),
    ...words.flatMap((w) => [`"${w}":`, '  id: int pk', `  kind: ${w}_kind`, `  "${w}": int? > class.id`]),
  ].join('\n'),
}

export const fixtures: Fixture[] = [complete, reserved, keys, awkward, ...samples, ...docs]
export const valid: Fixture[] = fixtures.filter((f) => f !== awkward)
export const schemaOf = (fixture: Fixture) => parseSchema(fixture.text)
