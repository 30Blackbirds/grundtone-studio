import { createTheme } from '@grundtone/core'
import type { ColorSlot, Tokens } from '~~/server/lib/tokens'
import { INLINE_CONTRAST } from './color-slot-groups'
import { evaluatePair, type WcagOptions } from './contrast'

export interface ContrastPair {
  fg: ColorSlot
  bg: ColorSlot
  labelKey: string
  size?: WcagOptions['size']
}

/**
 * Pairs the editor lists on their own. The rest stand next to a colour field
 * (INLINE_CONTRAST): one number in two places could come to differ.
 */
export const LISTED_CONTRAST: readonly ContrastPair[] = [
  { fg: 'textSecondary', bg: 'background', labelKey: 'textSecondaryOnBackground' },
  { fg: 'textTertiary', bg: 'background', labelKey: 'textTertiaryOnBackground', size: 'large' },
  { fg: 'onPrimary', bg: 'primaryDark', labelKey: 'onPrimaryOnPrimaryDark' },
  { fg: 'onPrimary', bg: 'primaryLight', labelKey: 'onPrimaryOnPrimaryLight' },
]

const ALL_PAIRS: readonly ContrastPair[] = [...Object.values(INLINE_CONTRAST), ...LISTED_CONTRAST]

/** Every colour of a theme, with the design system's own for slots not set. */
export function resolvedColors(tokens: Tokens, mode: 'base' | 'dark'): Record<ColorSlot, string> {
  const theme = createTheme({
    light: tokens.colors ?? {},
    dark: { ...tokens.colors, ...tokens.dark?.colors },
  })
  return (mode === 'dark' ? theme.dark : theme.light).colors as Record<ColorSlot, string>
}

/**
 * How many pairs are hard to read, as the editor shows them. Dark counts only
 * when the brand has dark colours. A colour that cannot be read as hex is not
 * counted: no answer is not a warning.
 */
export function contrastWarnings(tokens: Tokens): number {
  const dark = Object.keys(tokens.dark?.colors ?? {}).length > 0
  return (dark ? (['base', 'dark'] as const) : (['base'] as const)).reduce((sum, mode) => {
    const colors = resolvedColors(tokens, mode)
    const poor = ALL_PAIRS.filter((p) => {
      const level = evaluatePair(colors[p.fg], colors[p.bg], { size: p.size })?.level
      return level === 'fail' || level === 'AA-large'
    })
    return sum + poor.length
  }, 0)
}
