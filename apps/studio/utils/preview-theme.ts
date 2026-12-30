import { createTheme, type Theme } from '@grundtone/core'
import type { FontSlot, Tokens } from '~~/server/lib/tokens'
import { fontChain } from './font-chain'
import type { FontSlotKey } from './fonts'

/** The theme an app gets for these tokens in light or dark, as the SDK builds it. */
export function previewTheme(tokens: Tokens, mode: 'base' | 'dark'): Theme {
  const { dark, assets: _assets, ...light } = tokens
  const themes = createTheme({
    light,
    dark: { ...light, colors: { ...light.colors, ...dark?.colors } },
  } as Parameters<typeof createTheme>[0])
  return mode === 'dark' ? themes.dark : themes.light
}

/**
 * The family name an uploaded font gets in the preview. Not its own name: that
 * may be the name of a font Studio itself uses, and would change Studio too.
 */
export const previewFamily = (role: FontSlotKey) => `brand-preview-${role}`

export function previewFontFamily(slot: FontSlot, role: FontSlotKey): string {
  return fontChain(slot.source === 'custom' ? previewFamily(role) : slot.family, slot.fallbacks)
}
