import { and, eq, sql } from 'drizzle-orm'
import { db } from '~~/server/db'
import { activeVersion, configVersion } from '~~/server/db/schema'
import { referencedAssets } from '~~/server/lib/asset-upload'
import { restoreOldNames } from '~~/server/lib/live-files'
import { deleteObject, paths } from '~~/server/lib/storage'
import type { Tokens } from '~~/server/lib/tokens'

const draftOf = (projectId: string) =>
  and(eq(configVersion.projectId, projectId), eq(configVersion.status, 'draft'))

/**
 * Throws the draft away. What is live does not change. A brand that was never
 * published keeps its draft, which is all it has.
 */
export async function deleteDraft(
  projectId: string,
): Promise<{ version: number } | 'no_draft' | 'never_published'> {
  const [live] = await db
    .select({ version: configVersion.version, tokens: configVersion.tokensJson })
    .from(activeVersion)
    .innerJoin(configVersion, eq(activeVersion.configVersionId, configVersion.id))
    .where(eq(activeVersion.projectId, projectId))
  if (!live) {
    const [draft] = await db
      .select({ id: configVersion.id })
      .from(configVersion)
      .where(draftOf(projectId))
    return draft ? 'never_published' : 'no_draft'
  }

  const [gone] = await db
    .delete(configVersion)
    .where(draftOf(projectId))
    .returning({ version: configVersion.version, tokens: configVersion.tokensJson })
  if (!gone) return 'no_draft'

  // The draft is gone by now, so a storage that will not answer is a warning.
  try {
    await removeUploads(projectId, gone.tokens as Tokens)
    await restoreOldNames(projectId, live.version, live.tokens as Tokens)
  } catch (err) {
    console.warn(
      `[delete-draft] files of ${projectId} were not removed: ${(err as Error)?.message ?? String(err)}`,
    )
  }
  return { version: gone.version }
}

/** The files only this draft used. A version, or a draft made since, keeps its own. */
async function removeUploads(projectId: string, tokens: Tokens): Promise<void> {
  const rows = await db
    .select({ tokens: configVersion.tokensJson })
    .from(configVersion)
    .where(eq(configVersion.projectId, projectId))
  const kept = new Set(
    rows.flatMap((r) => referencedAssets(r.tokens as Tokens).map((file) => file.name)),
  )
  const names = referencedAssets(tokens).map((file) => file.name)
  await Promise.all(
    names
      .filter((name) => !kept.has(name))
      .map((name) => deleteObject(paths(projectId).draftAsset(name))),
  )
}

/**
 * A draft that is the same as what is live is nothing to publish, so none is
 * left. One statement: a draft saved by somebody else in between is another
 * theme and stays.
 */
export async function dropIfLive(draftId: string): Promise<boolean> {
  const gone = await db
    .delete(configVersion)
    .where(
      and(
        eq(configVersion.id, draftId),
        eq(configVersion.status, 'draft'),
        sql`exists (
          select 1 from ${activeVersion} a join ${configVersion} live on live.id = a.config_version_id
          where a.project_id = ${configVersion}.project_id
            and live.tokens_json = ${configVersion}.tokens_json
            and live.theme_source is not distinct from ${configVersion}.theme_source
        )`,
      ),
    )
    .returning({ id: configVersion.id })
  return gone.length > 0
}
