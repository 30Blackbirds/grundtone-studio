import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '~~/server/db'
import { apiKey } from '~~/server/db/schema'
import { recordAuditEvent } from '~~/server/lib/audit'
import { generateApiKey } from '~~/server/lib/api-keys'
import { API_KEY_ENVIRONMENTS } from '~~/server/lib/constants'
import { grantMachineProjectRole } from '~~/server/lib/authorizer'
import {
  appKindSchema,
  assertMayHandle,
  auditKeyLabel,
  keyDomainsSchema,
  keyNameSchema,
  requireKeyAccess,
} from '~~/server/lib/key-access'

const bodySchema = z.object({
  name: keyNameSchema,
  environment: z.enum(API_KEY_ENVIRONMENTS).default(API_KEY_ENVIRONMENTS[0]),
  // `publishable` (pk_) = read-only CDN key. `secret` (sk_) = editor-write key
  // for headless token management (CLI); its editor grant is a PDP machine tuple.
  keyType: z.enum(['publishable', 'secret']).default('publishable'),
  // Which steps the screen shows for the app. A secret key has none.
  appKind: appKindSchema.optional(),
  allowedOrigins: keyDomainsSchema.default([]),
  // Per-key requests-per-minute cap enforced by the /k/[key] handler.
  // Default matches the DB default (1000) so existing callers that omit
  // the field stay on the same plan they had before this field was
  // editable. Upper bound 1_000_000 is plenty of headroom without
  // exposing us to integer-overflow surprises.
  rateLimit: z.number().int().min(1).max(1_000_000).default(1000),
})

defineRouteMeta({
  openAPI: {
    summary:
      'Genererer en ny API-nøgle med et navn (returnerer plaintext én gang); kræver projekt-editor.',
    description:
      'Genererer en ny API-nøgle og returnerer plaintext-værdien én gang (kun hash gemmes). name er påkrævet, 1-60 tegn. appKind er website (standard), vue, react eller javascript. En editor kan lave testnøgler, som viser kladden; alle andre nøgler kræver projekt-admin.',
    tags: ['API-keys'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  const access = await requireKeyAccess(event, projectId)

  const parsed = bodySchema.safeParse((await readBody(event)) ?? {})
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message })
  }

  assertMayHandle(access, parsed.data)

  const forApp = parsed.data.keyType === 'publishable'
  if (!forApp && parsed.data.appKind) {
    throw createError({ statusCode: 400, statusMessage: 'Only a key for apps has a kind' })
  }

  const generated = generateApiKey(parsed.data.environment, parsed.data.keyType)

  const [created] = await db
    .insert(apiKey)
    .values({
      projectId,
      name: parsed.data.name,
      keyHash: generated.hash,
      keyPrefix: generated.prefix,
      keyType: parsed.data.keyType,
      appKind: forApp ? (parsed.data.appKind ?? 'website') : null,
      environment: parsed.data.environment,
      allowedOrigins: parsed.data.allowedOrigins,
      rateLimit: parsed.data.rateLimit,
      createdBy: access.userId,
      createdByEmail: event.context.auth?.email ?? null,
    })
    .returning({
      id: apiKey.id,
      name: apiKey.name,
      keyPrefix: apiKey.keyPrefix,
      keyType: apiKey.keyType,
      appKind: apiKey.appKind,
      environment: apiKey.environment,
      allowedOrigins: apiKey.allowedOrigins,
      rateLimit: apiKey.rateLimit,
      createdAt: apiKey.createdAt,
    })

  // A secret key writes tokens as a `machine:{keyId}` principal — grant it the
  // editor tuple in the PDP (rides on the admin's browser JWT so tenant is
  // derived server-side). If the grant fails, roll the key back so no
  // authority-less secret is left behind.
  if (parsed.data.keyType === 'secret') {
    try {
      await grantMachineProjectRole(event, projectId, created.id, 'editor')
    } catch (err) {
      await db.delete(apiKey).where(eq(apiKey.id, created.id))
      throw err
    }
  }

  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: 'api_key.created',
    targetType: 'api_key',
    targetId: created.id,
    targetLabel: auditKeyLabel(created, access.project.name),
    after: {
      name: created.name,
      keyType: created.keyType,
      ...(created.appKind && { appKind: created.appKind }),
      environment: created.environment,
      allowedOrigins: created.allowedOrigins,
      rateLimit: created.rateLimit,
    },
  })

  return {
    ...created,
    plaintext: generated.plaintext,
  }
})
