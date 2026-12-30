import { generate, type Seeds } from '@grundtone-studio/palette'
import type { Tokens } from '~~/server/lib/tokens'

export type ThemeColors = NonNullable<Tokens['colors']>
export type ThemeMode = 'light' | 'dark'

/** What a person chose. All other colours of the theme are made from the seeds. */
export interface ThemeSource {
  seeds: Seeds
  overrides: Record<ThemeMode, ThemeColors>
}

/** A theme as it is saved: the choices, with no finished colours. */
export type ThemeDraft = Omit<Tokens, 'colors' | 'dark'> & ThemeSource

export interface StoredTheme {
  tokens: Tokens
  source: ThemeSource | null
}

const colorsOf = (tokens: Tokens, mode: ThemeMode): ThemeColors =>
  (mode === 'dark' ? tokens.dark?.colors : tokens.colors) ?? {}

/** The finished tokens. Dark gets all its colours, so a light one never decides it. */
export function finishTheme({ seeds, overrides, ...rest }: ThemeDraft): StoredTheme {
  return {
    tokens: {
      ...rest,
      colors: { ...generate(seeds, 'light'), ...overrides.light },
      dark: { colors: { ...generate(seeds, 'dark'), ...overrides.dark } },
    },
    source: { seeds, overrides },
  }
}

/**
 * Finished tokens from a caller that knows nothing of brand colours: an import, or
 * a script that read the theme and sent it back with one change. A colour that is
 * as it was stays generated, and a changed one counts as set by hand. Compared with
 * what was stored, not with a new theme, so that a later change in how themes are
 * made does not turn every colour into a hand-set one.
 */
export function keepSource(tokens: Tokens, previous: StoredTheme | null): StoredTheme {
  const source = previous?.source
  if (!source) return { tokens, source: null }
  const setIn = (mode: ThemeMode) => {
    const before = colorsOf(previous.tokens, mode)
    return Object.fromEntries(
      Object.entries(colorsOf(tokens, mode)).filter(([slot, value]) => {
        const key = slot as keyof ThemeColors
        return value !== undefined && (key in source.overrides[mode] || value !== before[key])
      }),
    ) as ThemeColors
  }
  const { colors: _colors, dark: _dark, ...rest } = tokens
  return finishTheme({
    ...rest,
    seeds: source.seeds,
    overrides: { light: setIn('light'), dark: setIn('dark') },
  })
}

/** For a brand from before generated themes, every colour it has was set by hand. */
export function describeTheme({ tokens, source }: StoredTheme): {
  seeds: Seeds | null
  overrides: ThemeSource['overrides']
} {
  return (
    source ?? {
      seeds: null,
      overrides: { light: colorsOf(tokens, 'light'), dark: colorsOf(tokens, 'dark') },
    }
  )
}
