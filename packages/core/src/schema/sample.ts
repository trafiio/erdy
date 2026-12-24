import { LOCALES, translate, type Locale } from '../i18n'

const BODY = `_types:
  post_status: [draft, published, archived]
  email: varchar(255)

users:
  id: int pk
  email: email unique
  name: string?
  created_at: datetime = now()

posts:
  id: int pk
  author_id: int > users.id
  title: string
  status: post_status = 'draft'

profiles:
  id: int pk
  user_id: int - users.id
  bio: text?

post_tags:
  post_id: int pk > posts.id delete:cascade
  tag_id: int pk > tags.id delete:cascade
  _indexes: [[post_id, tag_id]]

tags:
  id: int pk
  name: string unique
`

/** The starter diagram, with its comment header in the given language. */
export const sample = (locale: Locale) =>
  `${translate(locale, 'sample.header').split('\n').map((line) => (line ? `# ${line}` : '')).join('\n')}\n${BODY}`

export const isSample = (text: string) => (Object.keys(LOCALES) as Locale[]).some((locale) => sample(locale) === text)
