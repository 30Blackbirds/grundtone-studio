import { eq } from 'drizzle-orm'
import { db } from '~~/server/db'
import { apiKey } from '~~/server/db/schema'
import { recordAuditEvent } from '~~/server/lib/audit'
import { revokeMachineProjectRole } from '~~/server/lib/authorizer'
import { auditKeyLabel, loadKey, requireKeyAccess } from '~~/server/lib/key-access'
import { clearKey } from '~~/server/lib/served'

defineRouteMeta({
  openAPI: {
    summary: 'Tilbagekalder (soft-revoke) en API-nøgle; kræver projekt-editor.',
    description:
      'Soft-revoker en API-nøgle, så den ikke længere kan bruges. En offentlig nøgle afvises inden for et minut, også gennem CDN. En editor kan stoppe testnøgler, en admin dem alle.',
    tags: ['API-keys'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  const keyId = getRouterParam(event, 'keyId')
  if (!projectId || !keyId) {
    throw createError({ statusCode: 400, statusMessage: 'projectId and keyId required' })
  }

  const access = await requireKeyAccess(event, projectId)
  const key = await loadKey(access, keyId)

  const [updated] = await db
    .update(apiKey)
    .set({ revokedAt: new Date() })
    .where(eq(apiKey.id, key.id))
    .returning({
      id: apiKey.id,
      keyPrefix: apiKey.keyPrefix,
      keyType: apiKey.keyType,
      revokedAt: apiKey.revokedAt,
    })

  if (!updated) throw createError({ statusCode: 404, statusMessage: 'API key not found' })
  clearKey(projectId, key)

  // A secret key's authority is a PDP machine tuple — delete it so revocation is
  // complete in the source of truth, not just the local soft-revoke.
  if (updated.keyType === 'secret') {
    await revokeMachineProjectRole(event, projectId, key.id, 'editor')
  }

  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: 'api_key.revoked',
    targetType: 'api_key',
    targetId: updated.id,
    targetLabel: auditKeyLabel(key, access.project.name),
  })

  return updated
})
