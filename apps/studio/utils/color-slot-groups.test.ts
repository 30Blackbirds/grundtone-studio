import { describe, expect, it } from 'vitest'
import { COLOR_SLOTS } from '~~/server/lib/tokens'
import { COLOR_SLOT_GROUPS, MAIN_COLORS } from './color-slot-groups'
import da from '~~/i18n/locales/da.json'
import en from '~~/i18n/locales/en.json'

// A colour in the schema and not here could be published and never seen; the
// other way round is a field the server refuses.
describe('the colours of the editor', () => {
  const grouped = COLOR_SLOT_GROUPS.flatMap((g) => g.slots)

  it('are the colours of the schema, each once', () => {
    expect([...grouped].sort()).toEqual([...COLOR_SLOTS].sort())
    expect(COLOR_SLOTS).toEqual(expect.arrayContaining([...MAIN_COLORS]))
  })

  it.each([
    ['da', da],
    ['en', en],
  ])('have a name of their own in %s', (_locale, texts) => {
    const names = grouped.map((slot) => (texts.tokens.color as Record<string, string>)[slot])
    expect(names).not.toContain(undefined)
    expect(new Set(names).size).toBe(names.length)
  })
})
