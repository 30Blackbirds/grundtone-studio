import { generate } from '@grundtone-studio/palette'
import { describe, expect, it } from 'vitest'
import type { Tokens } from '~~/server/lib/tokens'
import { describeTheme, finishTheme, keepSource, makeFromBrand } from './theme-source'

const BLUE = { primary: '#0059b3' }
const none = { light: {}, dark: {} }

describe('finishTheme', () => {
  it('changes every generated colour and no hand-set one when a brand colour changes', () => {
    const overrides = { light: { text: '#333333' }, dark: { background: '#101418' } }
    const { tokens } = finishTheme({ seeds: { primary: '#b3005a' }, overrides })
    expect(tokens.colors).toEqual({ ...generate({ primary: '#b3005a' }, 'light'), text: '#333333' })
    expect(tokens.dark?.colors).toEqual({
      ...generate({ primary: '#b3005a' }, 'dark'),
      background: '#101418',
    })
  })

  it('does not let a light colour decide the dark one', () => {
    const { tokens } = finishTheme({
      seeds: BLUE,
      overrides: { light: { text: '#333333' }, dark: {} },
    })
    expect(tokens.dark?.colors?.text).toBe(generate(BLUE, 'dark').text)
  })

  it('keeps corners, spacing and fonts', () => {
    const { tokens } = finishTheme({ seeds: BLUE, overrides: none, radius: { md: '1rem' } })
    expect(tokens.radius).toEqual({ md: '1rem' })
    expect(Object.keys(tokens).sort()).toEqual(['colors', 'dark', 'radius'])
  })
})

describe('keepSource', () => {
  const stored = finishTheme({ seeds: BLUE, overrides: { light: { text: '#333333' }, dark: {} } })

  it('counts only the changed colour as set by hand', () => {
    const sent = { ...stored.tokens, colors: { ...stored.tokens.colors, surface: '#fafafa' } }
    expect(keepSource(sent, stored).source).toEqual({
      seeds: BLUE,
      overrides: { light: { text: '#333333', surface: '#fafafa' }, dark: {} },
    })
  })

  it('gives a colour that was taken away its generated value', () => {
    const { text: _text, ...colors } = stored.tokens.colors!
    const kept = keepSource({ ...stored.tokens, colors }, stored)
    expect(kept.source?.overrides.light).toEqual({})
    expect(kept.tokens.colors?.text).toBe(generate(BLUE, 'light').text)
  })

  it('still says generated when themes are made in another way than when it was stored', () => {
    const older = {
      ...stored,
      tokens: { ...stored.tokens, colors: { ...stored.tokens.colors, surface: '#abcdef' } },
    }
    expect(keepSource(older.tokens, older).source?.overrides.light).toEqual({ text: '#333333' })
  })

  it.each([
    ['an old brand', { tokens: { colors: { primary: '#000000' } }, source: null }],
    ['a new brand', null],
  ])('leaves the tokens of %s alone', (_name, previous) => {
    const tokens: Tokens = { colors: { primary: '#0059b3' } }
    const kept = keepSource(tokens, previous)
    expect(kept).toEqual({ tokens, source: null })
    expect(kept.tokens).toBe(tokens)
  })
})

it('says that every colour of an old brand was set by hand, in light and dark apart', () => {
  const tokens: Tokens = { colors: { primary: '#0059b3' }, dark: { colors: { text: '#ffffff' } } }
  expect(describeTheme({ tokens, source: null })).toEqual({
    seeds: null,
    overrides: { light: { primary: '#0059b3' }, dark: { text: '#ffffff' } },
  })
})

describe('makeFromBrand', () => {
  const old = {
    tokens: {
      colors: { primary: '#123456', text: '#222222' },
      dark: { colors: { primary: '#abcdef', surface: '#181818' } },
      radius: { md: '9px' },
    } as Tokens,
    source: null,
  }

  it('makes every colour from the brand colour and keeps the rest of the theme', () => {
    expect(makeFromBrand(old, '#123456', false)).toEqual(
      finishTheme({ seeds: { primary: '#123456' }, overrides: none, radius: { md: '9px' } }),
    )
  })

  it('can keep the colours set by hand, but never the main one: it is the brand colour now', () => {
    expect(makeFromBrand(old, '#123456', true).source?.overrides).toEqual({
      light: { text: '#222222' },
      dark: { surface: '#181818' },
    })
  })
})
