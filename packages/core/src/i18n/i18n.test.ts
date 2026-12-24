import { describe, expect, it } from 'vitest'
import { createWarnings, resolveLocale, translate } from './index'
import en from './locales/en.json'
import vi from './locales/vi.json'
import zh from './locales/zh.json'

const placeholders = (text: string) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join()

describe('locale files', () => {
  it.each([['zh', zh], ['vi', vi]] as const)('%s matches the English keys and placeholders', (_, table) => {
    expect(Object.keys(table)).toEqual(Object.keys(en))
    for (const [key, text] of Object.entries(en) as [keyof typeof en, string][]) {
      expect(placeholders(table[key]), key).toBe(placeholders(text))
      expect(table[key].trim(), key).not.toBe('')
    }
  })
})

describe('translate', () => {
  it('fills placeholders and picks the singular form', () => {
    expect(translate('en', 'import.doneNotes', { tables: 2, refs: 1, count: 1 })).toContain('1 note')
    expect(translate('en', 'import.doneNotes', { tables: 2, refs: 1, count: 2 })).toContain('2 notes')
    expect(translate('vi', 'import.noTables')).not.toBe(translate('en', 'import.noTables'))
  })
  it('resolves the locale from the saved choice, then the browser', () => {
    expect(resolveLocale('vi', ['en-US'])).toBe('vi')
    expect(resolveLocale(null, ['fr-FR', 'zh-TW'])).toBe('zh')
    expect(resolveLocale('xx', ['fr'])).toBe('en')
  })
  it('keeps each warning once', () => {
    const { warn, list } = createWarnings('en')
    warn('import.noTables')
    warn('import.noTables')
    expect(list()).toEqual(['No tables found'])
  })
})
