import { desc, eq } from 'drizzle-orm'
import { db } from '~~/server/db'
import { apiKey } from '~~/server/db/schema'
import { requireKeyAccess } from '~~/server/lib/key-access'
import { seesTeam } from '~~/server/lib/project-access'

defineRouteMeta({
  openAPI: {
    summary: 'Lister projektets API-nøgler (metadata, ikke plaintext); kræver projekt-editor.',
    description:
      'Returnerer metadata for projektets API-nøgler (aldrig plaintext). En editor ser testnøglerne, en owner dem alle.',
    tags: ['API-keys'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  const access = await requireKeyAccess(event, projectId)

  const keys = await db
    .select({
      id: apiKey.id,
      name: apiKey.name,
      keyPrefix: apiKey.keyPrefix,
      keyType: apiKey.keyType,
      appKind: apiKey.appKind,
      environment: apiKey.environment,
      allowedOrigins: apiKey.allowedOrigins,
      rateLimit: apiKey.rateLimit,
      lastUsedAt: apiKey.lastUsedAt,
      revokedAt: apiKey.revokedAt,
      createdAt: apiKey.createdAt,
      createdBy: apiKey.createdBy,
      createdByEmail: apiKey.createdByEmail,
    })
    .from(apiKey)
    .where(eq(apiKey.projectId, projectId))
    .orderBy(desc(apiKey.createdAt))

  const named = await seesTeam(event, access.organization.id)
  return keys
    .filter(access.mayHandle)
    .map((k) =>
      named || k.createdBy === access.userId ? k : { ...k, createdBy: null, createdByEmail: null },
    )
})
