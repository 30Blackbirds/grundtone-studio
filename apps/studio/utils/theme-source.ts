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

/** What a person chose, also for a brand that has no brand colours. */
export interface ThemeChoices {
  seeds: Seeds | null
  overrides: ThemeSource['overrides']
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
export function describeTheme({ tokens, source }: StoredTheme): ThemeChoices {
  return (
    source ?? {
      seeds: null,
      overrides: { light: colorsOf(tokens, 'light'), dark: colorsOf(tokens, 'dark') },
    }
  )
}

/** What is sent to save it: the choices, or the finished tokens of an older brand. */
export function themeBody({ tokens, source }: StoredTheme): Tokens | ThemeDraft {
  if (!source) return tokens
  const { colors: _colors, dark: _dark, ...rest } = tokens
  return { ...rest, ...source }
}

const withSource = (theme: StoredTheme, source: ThemeSource) =>
  finishTheme(themeBody({ ...theme, source }) as ThemeDraft)

export function setSeeds(theme: StoredTheme, seeds: Seeds): StoredTheme {
  return withSource(theme, {
    seeds,
    overrides: theme.source?.overrides ?? { light: {}, dark: {} },
  })
}

/** Replaces the colours set by hand in one mode. The other mode is not touched. */
export function setHandSet(theme: StoredTheme, mode: ThemeMode, colors: ThemeColors): StoredTheme {
  const { tokens, source } = theme
  if (source) {
    return withSource(theme, { ...source, overrides: { ...source.overrides, [mode]: colors } })
  }
  if (mode === 'light') return { tokens: { ...tokens, colors }, source }
  const { dark: _dark, ...light } = tokens
  return { tokens: Object.keys(colors).length ? { ...light, dark: { colors } } : light, source }
}

/**
 * An older brand, made anew from one main colour. The main colour is not kept as
 * hand-set, or the buttons would no longer follow the brand colour.
 */
export function makeFromBrand(theme: StoredTheme, primary: string, keep: boolean): StoredTheme {
  const kept = (mode: ThemeMode): ThemeColors => {
    if (!keep) return {}
    const { primary: _primary, ...colors } = colorsOf(theme.tokens, mode)
    return colors
  }
  return withSource(theme, {
    seeds: { primary },
    overrides: { light: kept('light'), dark: kept('dark') },
  })
}
