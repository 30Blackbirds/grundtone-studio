import { createTheme } from '@grundtone/core'
import type { ColorSlot, Tokens } from '~~/server/lib/tokens'
import { evaluatePair, nearestPassing, type WcagLevel } from '@grundtone-studio/palette'

interface ContrastPair {
  fg: ColorSlot
  bg: ColorSlot
  /** The least contrast that passes: 4.5 for text, 3 for large text. */
  needs: 4.5 | 3
}

/** The pairs Studio checks. The brands page and the editor both count these. */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  { fg: 'text', bg: 'background', needs: 4.5 },
  { fg: 'text', bg: 'surface', needs: 4.5 },
  { fg: 'text', bg: 'secondary', needs: 4.5 },
  { fg: 'textSecondary', bg: 'background', needs: 4.5 },
  { fg: 'textTertiary', bg: 'background', needs: 3 },
  { fg: 'onPrimary', bg: 'primary', needs: 4.5 },
  { fg: 'onPrimary', bg: 'primaryDark', needs: 4.5 },
  { fg: 'onPrimary', bg: 'primaryLight', needs: 4.5 },
]

type Colors = Record<ColorSlot, string>
export const MODES = ['base', 'dark'] as const
export type Mode = (typeof MODES)[number]

const evaluate = (colors: Colors, pair: ContrastPair) =>
  evaluatePair(colors[pair.fg], colors[pair.bg], { size: pair.needs === 3 ? 'large' : 'normal' })

/** Every colour of a theme, with the design system's own for slots not set. */
export function resolvedColors(tokens: Tokens, mode: Mode): Colors {
  const theme = createTheme({
    light: tokens.colors ?? {},
    dark: { ...tokens.colors, ...tokens.dark?.colors },
  })
  return (mode === 'dark' ? theme.dark : theme.light).colors as Colors
}

export interface SlotContrast {
  /** The colour it is measured with. */
  other: ColorSlot
  needs: number
  /** null when it cannot be calculated, for example with transparency. */
  result: { ratio: number; level: WcagLevel } | null
  poor: boolean
  /** The nearest colour for this slot that can be read. null when there is none. */
  fix: string | null
}

/**
 * The contrast that says most about one colour: the pair furthest below what it
 * needs. A pair that cannot be calculated comes before one that passes, so it is
 * never taken for a pass. null when the colour is in no pair.
 */
export function slotContrast(colors: Colors, slot: ColorSlot): SlotContrast | null {
  const pairs = CONTRAST_PAIRS.filter((p) => p.fg === slot || p.bg === slot)
  const found = pairs.map((pair) => {
    const result = evaluate(colors, pair)
    const share = result ? result.ratio / pair.needs : 1
    return {
      other: pair.fg === slot ? pair.bg : pair.fg,
      needs: pair.needs,
      result,
      poor: share < 1,
      share,
    }
  })
  if (!found.length) return null
  const { share: _share, ...worst } = found.reduce((a, b) => (b.share < a.share ? b : a))
  return { ...worst, fix: worst.poor ? nearestPassing(colors, slot, pairs) : null }
}

export interface ContrastWarning extends ContrastPair {
  mode: Mode
  /** Rounded down to one decimal: 4.46 must not read as the 4.5 it does not reach. */
  ratio: number
}

/**
 * Every pair that is hard to read. Dark counts only when the brand has dark
 * colours. A colour that cannot be calculated is not in it: no answer is not a
 * warning.
 */
export function poorPairs(tokens: Tokens): ContrastWarning[] {
  const hasDark = Object.keys(tokens.dark?.colors ?? {}).length > 0
  return MODES.filter((mode) => mode === 'base' || hasDark).flatMap((mode) => {
    const colors = resolvedColors(tokens, mode)
    return CONTRAST_PAIRS.flatMap((pair) => {
      const result = evaluate(colors, pair)
      return result !== null && result.ratio < pair.needs
        ? [{ ...pair, mode, ratio: Math.floor(result.ratio * 10) / 10 }]
        : []
    })
  })
}
