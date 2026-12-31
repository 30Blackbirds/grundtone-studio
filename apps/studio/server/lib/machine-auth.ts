import { and, eq, isNull } from 'drizzle-orm'
import { getRequestHeader, type H3Event } from 'h3'
import { db } from '~~/server/db'
import { apiKey, project } from '~~/server/db/schema'
import { hashApiKey } from './api-keys'
import { countCall } from './call-counts'
import { enforceKeyRateLimit } from './key-rate-limit'
import { recordKeyUse } from './key-usage'
import { actAsMachine } from './machine-principal'

// A secret key arrives as `Authorization: Bearer sk_...` (never in a URL, unlike
// the publishable `pk_` CDN keys).
const MACHINE_BEARER_PREFIX = 'Bearer sk_'

/**
 * Authenticate a request bearing a per-project secret key (`sk_...`).
 *
 * A valid, non-revoked key becomes the actor `machine:{keyId}` (see
 * machine-principal.ts). The existing `requireProjectAccess` path then decides
 * from the key's editor grant, which exists only on its own project, so a
 * request for any other project is refused (least privilege).
 *
 * An invalid or revoked key leaves `context.auth` undefined and lets the route
 * guard answer 401. A key over its own rate limit is answered 429. Only does work when an `sk_` bearer is present, so it is a
 * no-op for browser (cookie) and public requests.
 */
export async function authenticateMachineKey(event: H3Event): Promise<void> {
  const authz = getRequestHeader(event, 'authorization')
  if (!authz?.startsWith(MACHINE_BEARER_PREFIX)) return

  const plaintext = authz.slice('Bearer '.length)
  const keyHash = hashApiKey(plaintext)

  const [row] = await db
    .select({
      id: apiKey.id,
      organizationId: project.organizationId,
      rateLimit: apiKey.rateLimit,
    })
    .from(apiKey)
    .innerJoin(project, eq(project.id, apiKey.projectId))
    .where(and(eq(apiKey.keyHash, keyHash), eq(apiKey.keyType, 'secret'), isNull(apiKey.revokedAt)))
  if (!row) return

  // Same signal as the CDN path (KH-987). Without this the `sk_` rows on the
  // key screen keep reading "never used" while the `pk_` rows next to them are
  // right — a wrong answer made harder to spot, not easier.
  recordKeyUse(keyHash)
  countCall(event, row.id, 'api')

  enforceKeyRateLimit(event, keyHash, row.rateLimit)

  await actAsMachine(event, row)
}
