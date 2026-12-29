import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import da from '../i18n/locales/da.json'
import en from '../i18n/locales/en.json'
import { datetimeFormats } from '../i18n/datetime-formats'
import { auditActionKey } from '../utils/audit-action-label'
import { AUDIT_ACTIONS } from '../utils/audit-actions'

// Real vue-i18n with the real locale files: the two failures this guards
// rendered silently (an empty date, a raw key), so only a real resolver shows
// them. vue-i18n is resolved through @nuxtjs/i18n (studio's direct dependency),
// i.e. the copy the app runs on, not a separately pinned one.
const nuxtI18n = createRequire(import.meta.url).resolve('@nuxtjs/i18n/package.json')
const { createI18n } = (await import(
  createRequire(nuxtI18n).resolve('vue-i18n')
)) as typeof import('vue-i18n')

const i18nFor = (locale: 'da' | 'en') =>
  createI18n({
    legacy: false,
    locale,
    missingWarn: false,
    fallbackWarn: false,
    messages: { da, en },
    datetimeFormats,
  }).global

describe.each(['da', 'en'] as const)('%s', (locale) => {
  const { t, d } = i18nFor(locale)

  it('translates every audit action label (keys contain dots)', () => {
    expect(AUDIT_ACTIONS.length).toBeGreaterThan(0)
    for (const action of [...AUDIT_ACTIONS, 'all']) {
      const label = t(auditActionKey(action))
      expect(label, action).not.toContain('audit.actions')
      expect(label.length, action).toBeGreaterThan(0)
    }
  })

  it('the plain dotted path is the failure mode (control)', () => {
    expect(t('audit.actions.config.published')).toBe('audit.actions.config.published')
  })

  it('renders every named date format non-empty', () => {
    const date = new Date('2026-09-17T08:30:00Z')
    for (const name of Object.keys(datetimeFormats[locale])) {
      expect(d(date, name), name).not.toBe('')
    }
  })
})

describe('counts pluralise', () => {
  const t = (locale: 'da' | 'en', key: string, n: number) => i18nFor(locale).t(key, { n }, n)

  it.each([
    ['da', 'versions.diffSummary', 1, '1 ændring fra versionen før'],
    ['da', 'versions.diffSummary', 2, '2 ændringer fra versionen før'],
    ['en', 'invite.expiresIn', 1, 'in 1 day'],
    ['en', 'invite.expiresIn', 0, 'in 0 days'],
    ['da', 'invite.expiresIn', 1, 'om 1 dag'],
    ['da', 'invite.expiresIn', 6, 'om 6 dage'],
  ] as const)('%s %s n=%i -> %s', (locale, key, n, expected) => {
    expect(t(locale, key, n)).toBe(expected)
  })
})
