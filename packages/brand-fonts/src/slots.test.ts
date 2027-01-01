import { describe, expect, it } from 'vitest'
import { fontFileName } from './slots'

describe('fontFileName', () => {
  it('slugs family names into schema-valid references', () => {
    expect(fontFileName('Asp Grotesk', 400)).toBe('fonts/asp-grotesk-400.woff2')
    expect(fontFileName('Asp Grotesk', 400, 'body')).toBe('fonts/body-asp-grotesk-400.woff2')
    expect(fontFileName('Asp Grotesk', 400, 'heading')).toBe('fonts/heading-asp-grotesk-400.woff2')
    // æ/ø har ingen NFKD-dekomposition og droppes; å → a + ring → 'a'
    expect(fontFileName('Æøå Sans! 2.0', 700)).toBe('fonts/a-sans-2-0-700.woff2')
  })

  it('always matches the tokens-schema fontFile pattern', () => {
    const pattern = /^fonts\/[a-z0-9-]+\.woff2$/
    for (const name of ['---', '!!!', '日本語フォント', 'x'.repeat(200)]) {
      expect(fontFileName(name, 400)).toMatch(pattern)
    }
  })
})
