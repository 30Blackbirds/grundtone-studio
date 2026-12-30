import { and, eq, inArray, isNull, notInArray } from 'drizzle-orm'
import { db } from '../db'
import { fontLicenceAttestation } from '../db/schema'
import { referencedAssets } from './asset-upload'
import { curatedFontFiles } from './curated-fonts'
import { copyObject, deleteObject, listObjects, objectExists, paths, putObject } from './storage'
import type { Tokens } from './tokens'

// The one place that decides what apps get. Publishing and going back to an
// older version both end here, so both change the whole theme: colours, logo and
// fonts, and the record of which fonts are served.

const LIVE_CACHE = 'public, max-age=60, must-revalidate'

interface VersionFile {
  name: string
  contentType: string
}

/** Every logo and font file a version needs, uploaded or from the list of fonts. */
export function versionFiles(tokens: Tokens): VersionFile[] {
  const slots = tokens.typography?.slots
  const curated = (['heading', 'body'] as const).flatMap((key) => {
    const slot = slots?.[key]
    return slot?.source === 'curated'
      ? curatedFontFiles(slot.family, slot.weights, key).map((f) => ({
          name: f.name,
          contentType: 'font/woff2',
        }))
      : []
  })
  return [...referencedAssets(tokens), ...curated]
}

/** The files of a published version that are gone from its archive. */
export async function missingFiles(
  projectId: string,
  version: number,
  tokens: Tokens,
): Promise<string[]> {
  const p = paths(projectId)
  const files = versionFiles(tokens)
  const found = await Promise.all(files.map((f) => objectExists(p.versionedAsset(version, f.name))))
  return files.filter((_, i) => !found[i]).map((f) => f.name)
}

/**
 * Makes an archived version the one apps get. Logo and fonts go first and the
 * stylesheet after, so a new stylesheet never points at a file that is not there.
 */
export async function makeLive(
  projectId: string,
  version: number,
  theme: { tokens: Tokens; json: string; css: string },
): Promise<void> {
  const p = paths(projectId)
  const files = versionFiles(theme.tokens)
  const logo = theme.tokens.assets?.logo
  // Apps may use /k/{key}/logo.svg, which stays the same when the logo changes.
  const copies = files.map((f) => ({ ...f, to: f.name }))
  if (logo) {
    const to = `logo.${logo.type}`
    const file = files.find((f) => f.name === logo.file)
    if (file && file.name !== to) copies.push({ ...file, to })
  }

  await Promise.all(
    copies.map((f) =>
      copyObject(p.versionedAsset(version, f.name), p.currentAsset(f.to), {
        contentType: f.contentType,
        cacheControl: LIVE_CACHE,
      }),
    ),
  )
  await Promise.all([
    putObject(p.currentJson, theme.json, {
      contentType: 'application/json',
      cacheControl: LIVE_CACHE,
    }),
    putObject(p.currentCss, theme.css, { contentType: 'text/css', cacheControl: LIVE_CACHE }),
  ])
  await removeOthers(projectId, new Set(copies.map((f) => p.currentAsset(f.to))))
  await recordServedFonts(
    projectId,
    files.map((f) => f.name).filter((n) => n.startsWith('fonts/')),
  )
}

/**
 * A removed logo must stop being served, and so must a font: its licence was
 * given for the time it is in use. The version is live by now, so a storage that
 * will not delete is a warning and not a failed publish.
 */
async function removeOthers(projectId: string, keep: Set<string>): Promise<void> {
  try {
    const stored = await listObjects(paths(projectId).currentAsset(''))
    await Promise.all(stored.filter((key) => !keep.has(key)).map((key) => deleteObject(key)))
  } catch (err) {
    console.warn(
      `[live-files] old files of ${projectId} were not removed: ${(err as Error)?.message ?? String(err)}`,
    )
  }
}

/**
 * The retention clock of the font licences (jura §16a). One field carries both
 * directions: it starts for files that are no longer served and is cleared for
 * files that are served again. `isNull` keeps a running clock where it is, or
 * every publish would put the deletion off.
 */
async function recordServedFonts(projectId: string, served: string[]): Promise<void> {
  const ofProject = eq(fontLicenceAttestation.projectId, projectId)
  if (served.length > 0) {
    await db
      .update(fontLicenceAttestation)
      .set({ servingEndedAt: null })
      .where(and(ofProject, inArray(fontLicenceAttestation.file, served)))
  }
  await db
    .update(fontLicenceAttestation)
    .set({ servingEndedAt: new Date() })
    .where(
      and(
        ofProject,
        isNull(fontLicenceAttestation.servingEndedAt),
        served.length > 0 ? notInArray(fontLicenceAttestation.file, served) : undefined,
      ),
    )
}
