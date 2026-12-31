// What a brand can choose of fonts. Used by the server and the browser, so there
// is no zod here: it would follow into the browser.

/** The three kinds of text a brand has a font for. */
export const FONT_SLOTS = ['heading', 'body', 'mono'] as const
export type FontSlotKey = (typeof FONT_SLOTS)[number]

/** The font token each of them sets, as in `--font-family-base`. */
export const SLOT_FAMILY = { heading: 'heading', body: 'base', mono: 'mono' } as const

export const FONT_WEIGHTS = [400, 500, 600, 700, 800] as const
export type FontWeight = (typeof FONT_WEIGHTS)[number]

interface LibraryFont {
  /** The name in @fontsource. Every one has the licence OFL-1.1. */
  pkg: string
  /** The weights the package has. */
  weights: readonly FontWeight[]
  /** Every letter has the same width. */
  mono?: true
}

const UP_TO_700 = [400, 500, 600, 700] as const

/** The fonts Studio has itself. They are never fetched from another site. */
export const FONT_LIBRARY = {
  'IBM Plex Sans': { pkg: 'ibm-plex-sans', weights: UP_TO_700 },
  Inter: { pkg: 'inter', weights: FONT_WEIGHTS },
  'Source Sans 3': { pkg: 'source-sans-3', weights: FONT_WEIGHTS },
  'Work Sans': { pkg: 'work-sans', weights: FONT_WEIGHTS },
  Manrope: { pkg: 'manrope', weights: FONT_WEIGHTS },
  'Public Sans': { pkg: 'public-sans', weights: FONT_WEIGHTS },
  'IBM Plex Mono': { pkg: 'ibm-plex-mono', weights: UP_TO_700, mono: true },
  'JetBrains Mono': { pkg: 'jetbrains-mono', weights: FONT_WEIGHTS, mono: true },
  'Source Code Pro': { pkg: 'source-code-pro', weights: FONT_WEIGHTS, mono: true },
} as const satisfies Record<string, LibraryFont>
export type LibraryFamily = keyof typeof FONT_LIBRARY

export const LIBRARY_FAMILIES = Object.keys(FONT_LIBRARY) as [LibraryFamily, ...LibraryFamily[]]

export const isLibraryFamily = (family: string): family is LibraryFamily =>
  Object.hasOwn(FONT_LIBRARY, family)

/** The library with the fonts that suit the slot first. All can be used everywhere. */
export function familiesFor(slot: FontSlotKey): LibraryFamily[] {
  const suits = (family: LibraryFamily) => 'mono' in FONT_LIBRARY[family] === (slot === 'mono')
  return [...LIBRARY_FAMILIES.filter(suits), ...LIBRARY_FAMILIES.filter((f) => !suits(f))]
}

const WEIGHT_WORDS =
  /(?:extra|ultra)[-_ ]?bold|semi[-_ ]?bold|demi(?:[-_ ]?bold)?|bold|medium|regular|book|light|thin|black|heavy|(?<!\d)[1-9]00(?!\d)/g

/**
 * What a font file most likely is, from its name. The last word for a weight counts,
 * because the name of the font comes first: `Blackletter-Regular`. A weight Studio
 * has not got gives the nearest one, and is not `exact`.
 */
export function readFontName(fileName: string): {
  weight: FontWeight
  exact: boolean
  italic: boolean
} {
  const italic = /italic|oblique/i.test(fileName) || /[-_ a-z]It(?=[-_ .]|$)/.test(fileName)
  const word = fileName.toLowerCase().match(WEIGHT_WORDS)?.at(-1) ?? 'regular'
  const said = weightOf(word)
  const weight = Math.min(800, Math.max(400, said)) as FontWeight
  return { weight, exact: weight === said, italic }
}

function weightOf(word: string): number {
  if (/^\d/.test(word)) return Number(word)
  if (/^(?:extra|ultra)/.test(word)) return 800
  if (/^(?:semi|demi)/.test(word)) return 600
  return { thin: 100, light: 300, medium: 500, bold: 700, black: 900, heavy: 900 }[word] ?? 400
}
