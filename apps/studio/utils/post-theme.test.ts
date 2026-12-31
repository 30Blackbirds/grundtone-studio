import { describe, expect, it, vi } from 'vitest'
import type { Tokens } from '~~/server/lib/tokens'
import { postTheme } from './post-theme'

// A canvas is how other forms of a colour are read. It keeps the last colour it knew.
let fill = ''
let font = ''
vi.stubGlobal('document', {
  createElement: () => ({
    getContext: () => ({
      get font() {
        return font
      },
      set font(v: string) {
        if (!v.includes('var(')) font = v
      },
      get fillStyle() {
        return fill
      },
      set fillStyle(v: string) {
        if (v.startsWith('#')) fill = v
        if (v === 'rebeccapurple') fill = '#663399'
      },
    }),
  }),
})

const tokens = (more: object = {}) =>
  ({
    colors: { primary: '#9a1b1b', secondary: '#1d6a72', background: '#fffdf8' },
    dark: { colors: { background: '#120d0d' } },
    ...more,
  }) as unknown as Tokens

describe('backgrounds', () => {
  it('are the brand colours, and the light and dark page', () => {
    expect(postTheme(tokens(), { primary: '#AA0000', secondary: '#00aa00' }).grounds).toEqual({
      main: '#aa0000',
      second: '#00aa00',
      light: '#fffdf8',
      dark: '#120d0d',
    })
  })

  it('have no second when the brand was made without one', () => {
    expect(postTheme(tokens(), { primary: '#aa0000' }).grounds.second).toBeUndefined()
  })

  it('come from the theme for a brand made before brand colours', () => {
    expect(postTheme(tokens(), null).grounds).toMatchObject({ main: '#9a1b1b', second: '#1d6a72' })
    const plain = tokens({ colors: { primary: '#9a1b1b' } })
    expect(postTheme(plain, null).grounds.second).toBeUndefined()
  })

  it('can be written as a word, and an unknown one is not taken for black', () => {
    const named = tokens({ colors: { primary: 'rebeccapurple', secondary: 'no-such' } })
    expect(postTheme(named, null).grounds).toMatchObject({ main: '#663399' })
    expect(postTheme(named, null).grounds.second).toBeUndefined()
  })
})

describe('letters', () => {
  const slot = (weights: number[]) => ({
    source: 'curated',
    family: 'Inter',
    weights,
    fallbacks: ['humanist'],
  })
  const fonts = (heading: number[], body: number[]) =>
    postTheme(tokens({ typography: { slots: { heading: slot(heading), body: slot(body) } } }), null)
      .fonts

  it('use only the weights the brand has', () => {
    const { heading, line, button } = fonts([400, 500], [500, 600])
    expect([heading.weight, line.weight, button.weight]).toEqual([500, 500, 600])
    expect(heading.family).toContain('Inter')
  })

  it('are bold in a heading and plain in the text', () => {
    const { heading, line, button } = fonts([800, 700, 400], [700, 400])
    expect([heading.weight, line.weight, button.weight]).toEqual([700, 400, 700])
  })
})

it('uses a plain font when a canvas cannot read the one in the theme', () => {
  const family = (base: string) =>
    postTheme(tokens({ typography: { fontFamily: { base } } }), null).fonts.line.family
  expect(family('Georgia, serif')).toBe('Georgia, serif')
  expect(family('var(--font)')).toBe('sans-serif')
})

it.each([
  ['0.5rem', 0.5],
  ['8px', 0.5],
  ['0', 0],
])('reads a corner of %s', (md, corner) => {
  expect(postTheme(tokens({ radius: { md } }), null).corner).toBe(corner)
})
