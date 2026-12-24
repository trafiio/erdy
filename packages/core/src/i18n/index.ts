import en from './locales/en.json'
import vi from './locales/vi.json'
import zh from './locales/zh.json'

export const LOCALES = { en: 'English', zh: '中文', vi: 'Tiếng Việt' } as const
export type Locale = keyof typeof LOCALES
export const DEFAULT_LOCALE: Locale = 'en'
export const LOCALE_TAGS: Record<Locale, string> = { en: 'en-US', zh: 'zh-CN', vi: 'vi-VN' }

/** An application adds the keys of its own messages here, then calls addMessages. */
export interface ExtraMessages {}
export type MessageKey = keyof typeof en | keyof ExtraMessages
export type Params = Record<string, string | number>
/** A translatable message, resolved only when it is shown. */
export interface Message {
  key: MessageKey
  params?: Params
}
export type Translate = (message: MessageKey | Message, params?: Params) => string

const TABLES: Record<Locale, Record<string, string>> = { en: { ...en }, zh: { ...zh }, vi: { ...vi } }

export function addMessages(messages: Record<Locale, Record<string, string>>) {
  for (const locale of Object.keys(LOCALES) as Locale[]) Object.assign(TABLES[locale], messages[locale])
}

export const msg = (key: MessageKey, params?: Params): Message => (params ? { key, params } : { key })
export const rawMessage = (text: string) => msg('error.raw', { text })

export function translate(locale: Locale, message: MessageKey | Message, params?: Params): string {
  const { key, params: values = params } = typeof message === 'string' ? { key: message } as Message : message
  const table = TABLES[locale]
  // only the "one" plural form differs among the supported languages
  const single = values?.count !== undefined && new Intl.PluralRules(locale).select(Number(values.count)) === 'one'
  const text = (single ? table[`${key}_one`] : undefined) ?? table[key] ?? key
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values?.[name] ?? whole))
}

export const translator = (locale: Locale): Translate => (message, params) => translate(locale, message, params)

export const isLocale = (value: unknown): value is Locale => typeof value === 'string' && Object.hasOwn(LOCALES, value)

/** The saved choice, else the first supported browser language. */
export function resolveLocale(saved: string | null, preferred: readonly string[]): Locale {
  if (isLocale(saved)) return saved
  return preferred.map((tag) => tag.slice(0, 2).toLowerCase()).find(isLocale) ?? DEFAULT_LOCALE
}

export class LocalizedError extends Error {
  localized: Message
  constructor(localized: Message, options?: { code?: string }) {
    super(translate(DEFAULT_LOCALE, localized))
    this.localized = localized
    if (options?.code) Object.assign(this, { code: options.code })
  }
}

export type Warn = (key: MessageKey, params?: Params) => void

/** Collects warnings as translated, de-duplicated single lines. */
export function createWarnings(locale: Locale): { warn: Warn; list: () => string[] } {
  const seen = new Set<string>()
  return {
    warn: (key, params) => seen.add(translate(locale, key, params).replace(/[\r\n\u2028\u2029]+/g, ' ')),
    list: () => [...seen],
  }
}
