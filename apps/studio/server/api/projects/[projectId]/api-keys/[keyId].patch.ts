import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '~~/server/db'
import { apiKey } from '~~/server/db/schema'
import { recordAuditEvent } from '~~/server/lib/audit'
import {
  auditKeyLabel,
  keyDomainsSchema,
  keyNameSchema,
  loadKey,
  requireKeyAccess,
} from '~~/server/lib/key-access'
import { clearKey } from '~~/server/lib/served'

const bodySchema = z
  .object({ name: keyNameSchema.optional(), allowedOrigins: keyDomainsSchema.optional() })
  .refine((body) => body.name !== undefined || body.allowedOrigins !== undefined, {
    message: 'Send a name or allowedOrigins',
  })

defineRouteMeta({
  openAPI: {
    summary: 'Ændrer en API-nøgles navn og domæner; nøglen selv er den samme.',
    description:
      'Ændrer name (1-60 tegn) og/eller allowedOrigins (højst 20). Nøglen virker videre med samme værdi, og nye domæner gælder fra næste kald, der når Studio. En editor kan ændre testnøgler, en admin dem alle. En stoppet nøgle svarer 404.',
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

  const parsed = bodySchema.safeParse((await readBody(event)) ?? {})
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message })
  }
  if (parsed.data.allowedOrigins && key.keyType !== 'publishable') {
    throw createError({ statusCode: 400, statusMessage: 'Only a key for apps has domains' })
  }

  const before = { name: key.name, allowedOrigins: key.allowedOrigins }
  const after = { ...before, ...parsed.data }
  const changed = (['name', 'allowedOrigins'] as const).filter(
    (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
  )

  const [updated] = await db
    .update(apiKey)
    .set(after)
    .where(and(eq(apiKey.id, key.id), isNull(apiKey.revokedAt)))
    .returning({
      id: apiKey.id,
      name: apiKey.name,
      keyPrefix: apiKey.keyPrefix,
      keyType: apiKey.keyType,
      environment: apiKey.environment,
      allowedOrigins: apiKey.allowedOrigins,
      rateLimit: apiKey.rateLimit,
      createdAt: apiKey.createdAt,
    })
  if (!updated) throw createError({ statusCode: 404, statusMessage: 'API key not found' })

  if (changed.length === 0) return updated
  if (changed.includes('allowedOrigins')) clearKey(projectId, key)

  const only = (values: typeof after) =>
    Object.fromEntries(changed.map((field) => [field, values[field]]))
  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: 'api_key.updated',
    targetType: 'api_key',
    targetId: key.id,
    targetLabel: auditKeyLabel(updated, access.project.name),
    before: only(before),
    after: only(after),
  })

  return updated
})
