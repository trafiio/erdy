import { describe, expect, it } from 'vitest'
import { resolveLocale, translator } from './i18n'
import en from './locales/en.json'
import vi from './locales/vi.json'
import zh from './locales/zh.json'

const placeholders = (text: string) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join()

describe('locale files', () => {
  it.each([['zh', zh], ['vi', vi]] as const)('%s matches the English keys and placeholders', (_, table) => {
    expect(Object.keys(table).sort()).toEqual(Object.keys(en).sort())
    for (const [key, text] of Object.entries(en) as [keyof typeof en, string][]) {
      expect(placeholders(table[key]), key).toBe(placeholders(text))
      expect(table[key].trim(), key).not.toBe('')
    }
  })
})

describe('translator', () => {
  it('fills placeholders and picks the singular form', () => {
    const t = translator('en')
    expect(t('cli.failed', { count: 1 })).toBe('1 error')
    expect(t('cli.failed', { count: 2 })).toBe('2 errors')
    expect(t({ code: 'rename.taken', params: { name: 'a' } })).toContain('"a"')
  })

  it('resolves the locale from the chosen one, then the system', () => {
    expect(resolveLocale('vi', ['en-US'])).toBe('vi')
    expect(resolveLocale(null, ['fr-FR', 'zh-TW'])).toBe('zh')
    expect(resolveLocale('xx', ['fr'])).toBe('en')
  })
})
