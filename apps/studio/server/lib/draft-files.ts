import { referencedAssets } from './asset-upload'
import { curatedFontsOf, readCuratedFont } from './curated-fonts'
import { renderTheme } from './render-theme'
import { getObjectAsBuffer, paths } from './storage'
import { loadTokenSource } from './token-source'

/**
 * A file of the brand's draft, as publishing it now would make it. `undefined`
 * when there is no draft, `null` when the draft has no such file: a logo that
 * was removed in the draft must not come back from the published version.
 * Read anew every time, so a saved change shows at the next request.
 */
export async function draftFile(
  projectId: string,
  file: string,
): Promise<string | Buffer | null | undefined> {
  const draft = await loadTokenSource(projectId, 'draft')
  if (!draft) return undefined
  const { tokens, json, css } = renderTheme(draft.tokens)
  if (file === 'tokens.json') return json
  if (file === 'tokens.css') return css

  const curated = curatedFontsOf(tokens).find((f) => f.name === file)
  if (curated) return readCuratedFont(curated.family, curated.weight)

  // `logo.svg` is the address that stays the same when the logo changes.
  const logo = tokens.assets?.logo
  const name = logo && file === `logo.${logo.type}` ? logo.file : file
  const uploaded = referencedAssets(tokens).some((f) => f.name === name)
  return uploaded ? getObjectAsBuffer(paths(projectId).draftAsset(name)) : null
}
