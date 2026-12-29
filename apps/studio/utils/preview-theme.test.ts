import { describe, expect, it } from 'vitest'
import type { FontSlot, Tokens } from '~~/server/lib/tokens'
import { previewFontFamily, previewTheme } from './preview-theme'

const tokens = {
  colors: { primary: '#123456', background: '#fafafa' },
  radius: { md: '9px' },
  dark: { colors: { background: '#101010' } },
} as Tokens

describe('previewTheme', () => {
  it('uses the light colours in light', () => {
    expect(previewTheme(tokens, 'base').colors).toMatchObject({
      primary: '#123456',
      background: '#fafafa',
    })
  })

  it('puts the dark colours on top in dark, and keeps the shape', () => {
    const dark = previewTheme(tokens, 'dark')
    expect(dark.colors).toMatchObject({ primary: '#123456', background: '#101010' })
    expect(dark.radius.md).toBe('9px')
  })

  it('takes colours nobody set from the dark theme, as an app does', () => {
    const none = { colors: { primary: '#123456' } } as Tokens
    expect(previewTheme(none, 'dark').colors.background).not.toBe(
      previewTheme(none, 'base').colors.background,
    )
  })
})

describe('previewFontFamily', () => {
  const slot = { family: 'IBM Plex Sans', weights: [400], fallbacks: ['humanist'] }

  it('never gives an uploaded font its own name: Studio may use a font called that', () => {
    const custom = { ...slot, source: 'custom', files: {} } as unknown as FontSlot
    expect(previewFontFamily(custom, 'body')).toBe(
      "'brand-preview-body', Verdana, Geneva, sans-serif",
    )
  })

  it('uses the name of a library font', () => {
    const curated = { ...slot, source: 'curated' } as unknown as FontSlot
    expect(previewFontFamily(curated, 'body')).toBe("'IBM Plex Sans', Verdana, Geneva, sans-serif")
  })
})
