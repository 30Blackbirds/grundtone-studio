import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { FONT_LIBRARY, isLibraryFamily } from '~~/utils/fonts'
import { FONT_SLOTS, type FontSlotKey, fontFileName } from '@grundtone-studio/brand-fonts'
import type { Tokens } from './tokens'

// Kuraterede fonte (OFL, self-hostede via @fontsource-pakker — aldrig Google
// Fonts CDN, jf. selfhost-først-doktrinen). Publish kopierer de VALGTE vægte
// ind i projektets eget fonts/-præfiks, så kurateret og custom serveres
// uniformt via /k/{key}/fonts/... og tokens.css kan bruge relative url()'er
// der resolver mod CSS-filens egen placering. Latin-subset dækker dansk
// (æ/ø/å ligger i Latin-1 Supplement, som fontsource's latin inkluderer).

const _require = createRequire(import.meta.url)

/**
 * Læser én kurateret vægt fra @fontsource-pakken på disk. Kaster hvis
 * familien ikke er kurateret eller filen mangler i pakken — begge dele er
 * konfigurationsfejl der skal vælte publish højlydt, ikke give tavs 404
 * hos kunden.
 */
export async function readCuratedFont(family: string, weight: number): Promise<Buffer> {
  if (!isLibraryFamily(family)) {
    throw new Error(`Not a curated family: ${family}`)
  }
  const { pkg } = FONT_LIBRARY[family]
  const pkgRoot = _require.resolve(`@fontsource/${pkg}/package.json`)
  const file = pkgRoot.replace(/package\.json$/, `files/${pkg}-latin-${weight}-normal.woff2`)
  return readFile(file)
}

/** Reference-navnene publish skriver og CSS'en peger på — samme slug-regel som custom. */
export function curatedFontFiles(
  family: string,
  weights: number[],
  slot: FontSlotKey,
): Array<{ name: string; weight: number }> {
  return weights.map((weight) => ({ name: fontFileName(family, weight, slot), weight }))
}

/** Every file of a theme that comes from the list of fonts and not from an upload. */
export function curatedFontsOf(
  tokens: Tokens,
): Array<{ name: string; family: string; weight: number }> {
  return FONT_SLOTS.flatMap((key) => {
    const slot = tokens.typography?.slots?.[key]
    if (slot?.source !== 'curated') return []
    return curatedFontFiles(slot.family, slot.weights, key).map((f) => ({
      ...f,
      family: slot.family,
    }))
  })
}
