import { and, eq, inArray, isNull, notInArray } from 'drizzle-orm'
import { db } from '../db'
import { activeVersion, configVersion, fontLicenceAttestation } from '../db/schema'
import { hasHash, referencedAssets } from './asset-upload'
import { withBrandLock, type Tx } from './brand-lock'
import { curatedFontFiles } from './curated-fonts'
import { clearBrand } from './served'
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

async function missing(files: VersionFile[], keyOf: (name: string) => string): Promise<string[]> {
  const names = files.map((f) => f.name)
  const found = await Promise.all(names.map((name) => objectExists(keyOf(name))))
  return names.filter((_, i) => !found[i])
}

/** The files of a published version that are gone from its archive. */
export const missingFiles = (projectId: string, version: number, tokens: Tokens) =>
  missing(versionFiles(tokens), (name) => paths(projectId).versionedAsset(version, name))

/** The uploads a draft names that this brand does not have. */
export const missingUploads = (projectId: string, tokens: Tokens) =>
  missing(referencedAssets(tokens), (name) => paths(projectId).draftAsset(name))

/**
 * Files from before names had a hash: the latest upload has taken the name in
 * the draft folder, and the next publish would bring it back. Only without a
 * draft, which keeps the files it was made with.
 */
export async function restoreOldNames(
  projectId: string,
  version: number,
  tokens: Tokens,
): Promise<void> {
  const old = referencedAssets(tokens).filter((f) => !hasHash(f.name))
  if (old.length === 0) return
  const [draft] = await db
    .select({ id: configVersion.id })
    .from(configVersion)
    .where(and(eq(configVersion.projectId, projectId), eq(configVersion.status, 'draft')))
  if (draft) return
  const p = paths(projectId)
  await Promise.all(
    old.map((f) =>
      copyObject(p.versionedAsset(version, f.name), p.draftAsset(f.name), {
        contentType: f.contentType,
      }),
    ),
  )
}

interface LiveVersion {
  id: string
  number: number
  tokens: Tokens
  json: string
  css: string
}

/**
 * Makes an archived version the one apps get, and says so in the database. One at
 * a time for each brand: two at once would remove each other's files.
 */
export async function goLive(
  projectId: string,
  version: LiveVersion,
  by: { userId: string; email: string | null },
): Promise<void> {
  try {
    await withBrandLock(projectId, async (tx) => {
      // The pointer last: Studio must not call a version live before apps get it.
      await copyToCurrent(tx, projectId, version)
      const now = {
        configVersionId: version.id,
        activatedAt: new Date(),
        activatedBy: by.userId,
        activatedByEmail: by.email,
      }
      await tx
        .insert(activeVersion)
        .values({ projectId, ...now })
        .onConflictDoUpdate({ target: activeVersion.projectId, set: now })
    })
  } finally {
    // Also after a failure: files may have changed before it.
    clearBrand(projectId)
  }
}

/** Logo and fonts first: a new stylesheet must not point at a file that is not there. */
async function copyToCurrent(tx: Tx, projectId: string, version: LiveVersion): Promise<void> {
  const p = paths(projectId)
  const files = versionFiles(version.tokens)
  const copy = (f: VersionFile, to: string) =>
    copyObject(p.versionedAsset(version.number, f.name), p.currentAsset(to), {
      contentType: f.contentType,
      cacheControl: LIVE_CACHE,
    })
  await Promise.all(files.map((f) => copy(f, f.name)))

  const served = files.map((f) => f.name)
  const logo = version.tokens.assets?.logo
  const logoFile = files.find((f) => f.name === logo?.file)
  const address = `logo.${logo?.type}`
  // Apps may use /k/{key}/logo.svg, which stays the same when the logo changes.
  if (logoFile && logoFile.name !== address) {
    await copy(logoFile, address)
    served.push(address)
  }

  await Promise.all([
    putObject(p.currentJson, version.json, {
      contentType: 'application/json',
      cacheControl: LIVE_CACHE,
    }),
    putObject(p.currentCss, version.css, { contentType: 'text/css', cacheControl: LIVE_CACHE }),
  ])
  const onlyThese = await removeOthers(projectId, new Set(served.map((n) => p.currentAsset(n))))
  await recordServedFonts(
    tx,
    projectId,
    served.filter((n) => n.startsWith('fonts/')),
    onlyThese,
  )
}

/**
 * A removed logo must stop being served, and so must a font: its licence was
 * given for the time it is in use. The version is live by now, so a storage that
 * will not delete is a warning and not a failed publish. False when it would not.
 */
async function removeOthers(projectId: string, keep: Set<string>): Promise<boolean> {
  try {
    const stored = await listObjects(paths(projectId).currentAsset(''))
    await Promise.all(stored.filter((key) => !keep.has(key)).map((key) => deleteObject(key)))
    return true
  } catch (err) {
    console.warn(
      `[live-files] old files of ${projectId} were not removed: ${(err as Error)?.message ?? String(err)}`,
    )
    return false
  }
}

/**
 * The retention clock of the font licences (jura §16a). One field carries both
 * directions: it starts for files that are no longer served and is cleared for
 * files that are served again. `isNull` keeps a running clock where it is, or
 * every publish would put the deletion off. It does not start while files that
 * could not be removed are still served.
 */
async function recordServedFonts(
  tx: Tx,
  projectId: string,
  served: string[],
  onlyThese: boolean,
): Promise<void> {
  const ofProject = eq(fontLicenceAttestation.projectId, projectId)
  if (served.length > 0) {
    await tx
      .update(fontLicenceAttestation)
      .set({ servingEndedAt: null })
      .where(and(ofProject, inArray(fontLicenceAttestation.file, served)))
  }
  if (!onlyThese) return
  await tx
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
