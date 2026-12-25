// The command line's words, including one for every code of @erdy/core.
import type { Code, Message } from '@erdy/core/messages'
import en from './locales/en.json'
import vi from './locales/vi.json'
import zh from './locales/zh.json'

export const LOCALES = ['en', 'zh', 'vi'] as const
export type Locale = (typeof LOCALES)[number]

type Key = keyof typeof en
// a code of the library without its words fails to compile
const TABLES: Record<Locale, Record<Key | Code, string>> = { en, zh, vi }

export type Translate = (message: Key | Message, params?: Record<string, string | number>) => string

export const translator = (locale: Locale): Translate => (message, params) => {
  const { code, params: values = params } = typeof message === 'string' ? { code: message, params } : message
  const table: Record<string, string> = TABLES[locale]
  // only the "one" plural form differs among these languages
  const single = values && 'count' in values && new Intl.PluralRules(locale).select(Number(values.count)) === 'one'
  const text = (single ? table[`${code}_one`] : undefined) ?? table[code] ?? code
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => String((values as Record<string, unknown> | undefined)?.[name] ?? whole))
}

const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale)

/** The given choice, else the first supported language of the system. */
export const resolveLocale = (chosen: string | null, preferred: readonly string[]): Locale =>
  isLocale(chosen) ? chosen : (preferred.map((tag) => tag.slice(0, 2).toLowerCase()).find(isLocale) ?? 'en')
