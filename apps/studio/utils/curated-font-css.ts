// The fonts of the library, for showing them in Studio. They are in the build,
// so nothing is asked from other sites.
const css = import.meta.glob('/node_modules/@fontsource/*/{400,500,600,700,800}.css')

const PACKAGES: Record<string, string> = {
  'IBM Plex Sans': 'ibm-plex-sans',
  Inter: 'inter',
  'Source Sans 3': 'source-sans-3',
  'Work Sans': 'work-sans',
  Manrope: 'manrope',
  'Public Sans': 'public-sans',
}

export async function loadCuratedFont(family: string, weights: readonly number[]): Promise<void> {
  const pkg = PACKAGES[family]
  if (!pkg) return
  await Promise.all(weights.map((w) => css[`/node_modules/@fontsource/${pkg}/${w}.css`]?.()))
}
