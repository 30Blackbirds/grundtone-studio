import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { db } from '~~/server/db'
import { activeVersion, configVersion } from '~~/server/db/schema'
import { recordAuditEvent } from '~~/server/lib/audit'
import { assertBrandCapacity, claimBrandSlot } from '~~/server/lib/brand-quota'
import { notifyBrandCountChanged } from '~~/server/lib/brand-hooks'
import { purgeProjectCdn } from '~~/server/lib/bunny'
import { makeLive, missingFiles } from '~~/server/lib/live-files'
import { requireProjectAccess } from '~~/server/lib/project-access'
import { getObjectAsString, paths } from '~~/server/lib/storage'
import { renderTokensCss } from '~~/server/lib/css-renderer'
import type { Tokens } from '~~/server/lib/tokens'

const bodySchema = z.object({ versionId: z.uuid() })

defineRouteMeta({
  openAPI: {
    summary:
      'Aktiverer (ruller tilbage til) en tidligere publiceret version med farver, logo og skrifttyper og purger CDN.',
    description:
      'Aktiverer en tidligere publiceret version (rollback): farver, logo og skrifttyper hentes fra versionens arkiv, og CDN purges. Mangler en af filerne, er svaret 409 (version_files_missing), og intet ændres. Kræver editor.',
    tags: ['Versions'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  const access = await requireProjectAccess(event, projectId, 'editor')

  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message })
  }

  const [version] = await db
    .select()
    .from(configVersion)
    .where(
      and(
        eq(configVersion.id, parsed.data.versionId),
        eq(configVersion.projectId, projectId),
        eq(configVersion.status, 'published'),
      ),
    )
  if (!version) {
    throw createError({ statusCode: 404, statusMessage: 'Published version not found' })
  }

  // Before anything is written: an old theme without its logo or fonts is not
  // that version, so then the live one stays.
  const tokens = version.tokensJson as Tokens
  const missing = await missingFiles(projectId, version.version, tokens)
  if (missing.length > 0) {
    console.error(`[activate] v${version.version} of ${projectId} lacks ${missing.join(', ')}`)
    throw createError({
      statusCode: 409,
      statusMessage: 'Files of this version are missing',
      data: { code: 'version_files_missing' },
    })
  }

  // Active-brand cap: only relevant if this project has no active version yet
  // (null for a rollback). A first activation creates the brand before any blob
  // write: the cap is re-checked under a per-organization lock and the
  // active_version row is written in that transaction. The upsert below then
  // refreshes the same row once the blobs are in place.
  const brandClaim = await assertBrandCapacity(access.organization.id, projectId)
  if (brandClaim) {
    await db.transaction((tx) =>
      claimBrandSlot(tx, brandClaim, {
        projectId,
        configVersionId: version.id,
        activatedBy: access.userId,
        activatedByEmail: event.context.auth?.email ?? null,
      }),
    )
    // A new brand changes the org's brand count; see publish.post.ts.
    notifyBrandCountChanged(access.organization.id)
  }

  // Rebuild "current" pointer files from the historical version's tokens.
  // Avoids re-reading from storage when the JSON is already in the DB row.
  const p = paths(projectId)
  const json = JSON.stringify(tokens, null, 2)

  // Try to reuse the previously rendered CSS; fall back to re-rendering.
  let css = await getObjectAsString(p.versionedCss(version.version))
  if (!css) css = renderTokensCss(tokens)

  await makeLive(projectId, version.version, { tokens, json, css })

  await db
    .insert(activeVersion)
    .values({
      projectId,
      configVersionId: version.id,
      activatedBy: access.userId,
      activatedByEmail: event.context.auth?.email ?? null,
    })
    .onConflictDoUpdate({
      target: activeVersion.projectId,
      set: {
        configVersionId: version.id,
        activatedAt: new Date(),
        activatedBy: access.userId,
        activatedByEmail: event.context.auth?.email ?? null,
      },
    })

  // Same rationale as publish: purge the CDN so the rolled-back tokens are
  // served immediately rather than after the 60s max-age expires. Dispatched
  // via `void` so the activate response doesn't wait on the network RTT.
  void purgeProjectCdn(projectId).catch((err) =>
    console.warn(`[activate] background purge crashed: ${(err as Error)?.message ?? String(err)}`),
  )

  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: 'config.activated',
    targetType: 'project',
    targetId: projectId,
    targetLabel: access.project.name,
    after: { version: version.version },
  })

  return { version: version.version, activatedAt: new Date() }
})
