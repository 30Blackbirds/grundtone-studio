import { and, eq } from 'drizzle-orm'
import { db } from '~~/server/db'
import { apiKey } from '~~/server/db/schema'
import { recordAuditEvent } from '~~/server/lib/audit'
import { revokeMachineProjectRole } from '~~/server/lib/authorizer'
import { requireProjectAccess } from '~~/server/lib/project-access'
import { clearKey } from '~~/server/lib/served'

defineRouteMeta({
  openAPI: {
    summary: 'Tilbagekalder (soft-revoke) en API-nøgle; kræver projekt-admin.',
    description:
      'Soft-revoker en API-nøgle, så den ikke længere kan bruges. En offentlig nøgle afvises inden for et minut, også gennem CDN. Kræver projekt-admin.',
    tags: ['API-keys'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  const keyId = getRouterParam(event, 'keyId')
  if (!projectId || !keyId) {
    throw createError({ statusCode: 400, statusMessage: 'projectId and keyId required' })
  }

  const access = await requireProjectAccess(event, projectId, 'admin')

  const [row] = await db
    .update(apiKey)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKey.id, keyId), eq(apiKey.projectId, projectId)))
    .returning({
      id: apiKey.id,
      keyPrefix: apiKey.keyPrefix,
      keyHash: apiKey.keyHash,
      keyType: apiKey.keyType,
      revokedAt: apiKey.revokedAt,
    })

  if (!row) throw createError({ statusCode: 404, statusMessage: 'API key not found' })
  const { keyHash, ...updated } = row
  clearKey(projectId, { keyHash, keyPrefix: updated.keyPrefix })

  // A secret key's authority is a PDP machine tuple — delete it so revocation is
  // complete in the source of truth, not just the local soft-revoke.
  if (updated.keyType === 'secret') {
    await revokeMachineProjectRole(event, projectId, keyId, 'editor')
  }

  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: 'api_key.revoked',
    targetType: 'api_key',
    targetId: updated.id,
    targetLabel: `${updated.keyPrefix} (${access.project.name})`,
  })

  return updated
})
