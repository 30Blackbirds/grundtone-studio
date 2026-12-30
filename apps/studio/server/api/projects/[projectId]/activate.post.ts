import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { db } from '~~/server/db'
import { configVersion } from '~~/server/db/schema'
import { recordAuditEvent } from '~~/server/lib/audit'
import { assertBrandCapacity, claimBrandSlot } from '~~/server/lib/brand-quota'
import { notifyBrandCountChanged } from '~~/server/lib/brand-hooks'
import { goLive, missingFiles, restoreOldNames } from '~~/server/lib/live-files'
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

  // The files as they were published, byte for byte. Only a version whose files are
  // gone is written again from its row, where the fields have another order.
  const p = paths(projectId)
  const [archivedJson, archivedCss] = await Promise.all([
    getObjectAsString(p.versionedJson(version.version)),
    getObjectAsString(p.versionedCss(version.version)),
  ])
  const json = archivedJson || JSON.stringify(tokens, null, 2)
  const css = archivedCss || renderTokensCss(tokens)

  await restoreOldNames(projectId, version.version, tokens)
  await goLive(
    projectId,
    { id: version.id, number: version.version, tokens, json, css },
    { userId: access.userId, email: event.context.auth?.email ?? null },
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
