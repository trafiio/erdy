import { addMessages } from '@erdy/core/i18n'
import en from './locales/en.json'
import vi from './locales/vi.json'
import zh from './locales/zh.json'

type CliMessages = Record<keyof typeof en, string>

declare module '@erdy/core/i18n' {
  interface ExtraMessages extends CliMessages {}
}

addMessages({ en, zh, vi })

export * from '@erdy/core/i18n'
