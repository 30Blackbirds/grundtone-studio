import { describe, expect, it } from 'vitest'
import { familiesFor, LIBRARY_FAMILIES, readFontName } from './fonts'

describe('readFontName', () => {
  it.each([
    ['AspGrotesk-Regular.woff2', 400],
    ['AspGrotesk-Bold.woff2', 700],
    ['asp_grotesk_semi_bold.woff2', 600],
    ['AspGrotesk-DemiBold.woff2', 600],
    ['AspGrotesk-Demi.woff2', 600],
    ['AspGrotesk-ExtraBold.woff2', 800],
    ['Asp Ultra Bold.woff2', 800],
    ['AspGrotesk-Medium.woff2', 500],
    ['AspGrotesk-BoldItalic.woff2', 700],
    ['inter-latin-600-normal.woff2', 600],
    ['Asp500.woff2', 500],
    // The name of the font has a weight in it.
    ['Blackletter-Regular.woff2', 400],
    ['Boldonse-Medium.woff2', 500],
    // A width, and a year.
    ['AspGrotesk-SemiCondensed-Bold.woff2', 700],
    ['Asp-SemiCondensed.woff2', 400],
    ['Asp-1900.woff2', 400],
    // Studio has 400 to 800: the nearest.
    ['AspGrotesk-Light.woff2', 400],
    ['asp-100.woff2', 400],
    ['AspGrotesk-Black.woff2', 800],
    ['asp-900.woff2', 800],
    ['joan.woff2', 400],
  ])('%s is %i', (name, weight) => expect(readFontName(name).weight).toBe(weight))

  it.each([
    ['Asp-Light.woff2', false],
    ['asp-300.woff2', false],
    ['Asp-Black.woff2', false],
    ['Asp-Regular.woff2', true],
    ['Asp-Book.woff2', true],
    ['asp.woff2', true],
    ['Asp-ExtraBold.woff2', true],
  ])('%s has a weight Studio has: %s', (name, exact) =>
    expect(readFontName(name).exact).toBe(exact),
  )

  it.each([
    ['Asp-Italic.woff2', true],
    ['asp-700-italic.woff2', true],
    ['Asp-BoldOblique.woff2', true],
    ['Asp-It.woff2', true],
    ['Asp-BoldIt.woff2', true],
    ['Italiana-Regular.woff2', false],
    ['Digital-Bold.woff2', false],
    ['summit.woff2', false],
  ])('%s is italic: %s', (name, italic) => expect(readFontName(name).italic).toBe(italic))
})

describe('familiesFor', () => {
  it('has the whole library for each kind of text, the ones that suit it first', () => {
    for (const slot of ['heading', 'body', 'mono'] as const) {
      expect([...familiesFor(slot)].sort()).toEqual([...LIBRARY_FAMILIES].sort())
    }
    expect(familiesFor('mono')[0]).toBe('IBM Plex Mono')
    expect(familiesFor('heading')[0]).toBe('IBM Plex Sans')
  })
})
