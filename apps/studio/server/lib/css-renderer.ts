import { fontFileName } from './asset-upload'
import { cssFamilyName, fontChain } from '~~/utils/font-chain'
import { FONT_SLOTS, SLOT_FAMILY, type FontSlotKey } from '~~/utils/fonts'
import type { FontSlot, Tokens } from './tokens'

function camelToKebab(s: string): string {
  return s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)
}

/**
 * @font-face-blokke + font-family-kæde for ét font-slot (to-slot-revisionen
 * 2026-08-04). url()'erne er RELATIVE — de resolver mod CSS-filens egen
 * placering (/k/{key}/tokens.css → /k/{key}/fonts/...), så samme CSS virker
 * uanset origin/nøgle. Kæden følger forlægget: primær, fallback-stakkene i
 * valgt rækkefølge, og det generiske nøgleord udledt af SIDSTE fallback.
 */
function fontFaceBlocks(slot: FontSlot, slotKey: FontSlotKey): string[] {
  const out: string[] = []
  for (const weight of [...slot.weights].sort((a, b) => a - b)) {
    const file =
      slot.source === 'custom'
        ? slot.files[String(weight)]
        : fontFileName(slot.family, weight, slotKey)
    out.push(
      '',
      '@font-face {',
      `  font-family: '${cssFamilyName(slot.family)}';`,
      '  font-style: normal;',
      `  font-weight: ${weight};`,
      '  font-display: swap;',
      `  src: url('${file}') format('woff2');`,
      '}',
    )
  }
  return out
}

function colorLines(colors: NonNullable<Tokens['colors']>, indent: string): string[] {
  const out: string[] = []
  for (const [key, value] of Object.entries(colors)) {
    if (value === undefined) continue
    out.push(`${indent}--color-${camelToKebab(key)}: ${value};`)
  }
  return out
}

/**
 * Render token JSON into a CSS file with custom properties on :root.
 * Mirrors the layout that @grundtone/vue's applyThemeToDOM sets — so
 * dropping the file in via <link> reproduces the same theme statically.
 */
export function renderTokensCss(tokens: Tokens): string {
  const lines: string[] = [':root {']

  if (tokens.colors) {
    lines.push(...colorLines(tokens.colors, '  '))
  }

  if (tokens.spacing) {
    for (const [key, value] of Object.entries(tokens.spacing)) {
      if (value === undefined) continue
      lines.push(`  --space-${key}: ${value};`)
    }
  }

  if (tokens.typography?.fontFamily) {
    for (const [key, value] of Object.entries(tokens.typography.fontFamily)) {
      if (value === undefined) continue
      lines.push(`  --font-family-${key}: ${value};`)
    }
  }

  // After the written families: a font that was chosen wins over one of them.
  const slots = tokens.typography?.slots
  for (const key of FONT_SLOTS) {
    const slot = slots?.[key]
    if (!slot) continue
    lines.push(`  --font-family-${SLOT_FAMILY[key]}: ${fontChain(slot.family, slot.fallbacks)};`)
  }

  if (tokens.radius) {
    for (const [key, value] of Object.entries(tokens.radius)) {
      if (value === undefined) continue
      lines.push(`  --radius-${key}: ${value};`)
    }
  }

  lines.push('}')

  // Dark-override block (override model, 2026-07-29): only the colors that
  // differ. Two selectors mirror the SDK's mode semantics — OS preference via
  // the media query unless the host explicitly pinned light, and an explicit
  // opt-in via [data-gt-mode="dark"] that wins regardless of OS setting.
  const darkColors = tokens.dark?.colors
  if (darkColors && Object.values(darkColors).some((v) => v !== undefined)) {
    lines.push('')
    lines.push('@media (prefers-color-scheme: dark) {')
    lines.push(`  :root:not([data-gt-mode='light']) {`)
    lines.push(...colorLines(darkColors, '    '))
    lines.push('  }')
    lines.push('}')
    lines.push('')
    lines.push(`:root[data-gt-mode='dark'] {`)
    lines.push(...colorLines(darkColors, '  '))
    lines.push('}')
  }

  for (const key of FONT_SLOTS) {
    const slot = slots?.[key]
    if (slot) lines.push(...fontFaceBlocks(slot, key))
  }

  return lines.join('\n') + '\n'
}
