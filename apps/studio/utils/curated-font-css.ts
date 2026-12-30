import { FONT_LIBRARY, isLibraryFamily } from './fonts'

// The fonts of the library, for showing them in Studio. They are in the build,
// so nothing is asked from other sites.
const css = import.meta.glob('/node_modules/@fontsource/*/{400,500,600,700,800}.css')

export async function loadCuratedFont(family: string, weights: readonly number[]): Promise<void> {
  if (!isLibraryFamily(family)) return
  const { pkg } = FONT_LIBRARY[family]
  await Promise.all(weights.map((w) => css[`/node_modules/@fontsource/${pkg}/${w}.css`]?.()))
}
