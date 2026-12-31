import { and, eq, isNull } from 'drizzle-orm'
import { getRequestHeader, type H3Event } from 'h3'
import { db } from '~~/server/db'
import { apiKey } from '~~/server/db/schema'
import { hashApiKey } from './api-keys'
import { requireProvisioningFeature } from './entitlements'
import { countCall } from './call-counts'
import { enforceKeyRateLimit } from './key-rate-limit'
import { recordKeyUse } from './key-usage'
import { actAsMachine } from './machine-principal'

// Authenticate an ORG-scoped provisioning key (KH-964).
//
// A provisioning key arrives as `Authorization: Bearer prov_…` — never in a URL,
// like `sk_` and unlike the publishable `pk_` CDN keys.
const PROVISIONING_BEARER_PREFIX = 'Bearer prov_'

// 🔴 ENFORCED HERE, AT THE AUTHENTICATION LAYER, AND NOT PER ENDPOINT. The limit
// is a property of the KEY, so the place that resolves the key is the place that
// can apply it to every route the key can reach — the four provisioning
// endpoints today, and whatever is added next without anyone remembering.
//
// Before this, `api_key.rateLimit` was WRITTEN by five endpoints and READ for
// enforcement by exactly one: the CDN route. And that route refuses provisioning
// keys (`isNotNull(projectId)` plus a runtime check), so a provisioning key's
// stored limit was enforced on NO path it could use — armed against nothing by
// construction, while `provisioning_key.created` recorded `rateLimit` in the
// audit event as if it bound something.

export interface ProvisioningPrincipal {
  keyId: string
  organizationId: string
}

/**
 * 🔴 THE LOOKUP HAPPENS ON EVERY REQUEST, AND THAT IS THE CRITERION, NOT AN
 * IMPLEMENTATION DETAIL. AC-A3 requires that the NEXT request after a revoke is
 * refused with 401 — explicitly "not only after the machine JWT's 15 minutes".
 * So there is deliberately:
 *
 *   - no cache of the key→org mapping (the CDN route has a 30 s TTLCache for
 *     `pk_` keys; a 30 s window in which a revoked PROVISIONING key still
 *     creates projects and mints other keys is a different order of risk), and
 *   - no token minted once and reused across requests.
 *
 * `isNull(revokedAt)` is therefore part of the query, not a check applied to a
 * cached row. If someone adds a cache here later, AC-A3 is no longer met, and
 * the cell `a revoked key is refused on the very next call` is what turns red.
 *
 * Throws only for a key that WAS accepted: 429 over its rate limit, and 403/503
 * from the org's plan gate. An unknown or revoked key leaves
 * `context.provisioning` undefined and lets the route guard answer 401. Only does work when a `prov_` bearer is present, so it is a no-op
 * for browser, CDN and `sk_` traffic.
 */
export async function authenticateProvisioningKey(event: H3Event): Promise<void> {
  const authz = getRequestHeader(event, 'authorization')
  if (!authz?.startsWith(PROVISIONING_BEARER_PREFIX)) return

  const plaintext = authz.slice('Bearer '.length)
  const keyHash = hashApiKey(plaintext)

  const [row] = await db
    .select({ id: apiKey.id, organizationId: apiKey.organizationId, rateLimit: apiKey.rateLimit })
    .from(apiKey)
    .where(
      and(
        eq(apiKey.keyHash, keyHash),
        eq(apiKey.keyType, 'provisioning'),
        isNull(apiKey.revokedAt),
      ),
    )
  // 🔴 `organizationId` is nullable on the table, so a row whose scope is
  // missing is refused rather than narrowed. A provisioning key without an org
  // has no tenant to act in; the check constraint should make this unreachable,
  // and if it ever is reached the answer must be "no", not "undefined".
  if (!row || row.organizationId === null) return

  // 🔴 RECORDED BEFORE THE LIMIT IS CHECKED, mirroring the CDN route and for the
  // same reason: a key being hammered past its limit is a key in USE, and that
  // is exactly the question a leaked-key investigation asks (KH-987). Throttled
  // and fire-and-forget; never awaited.
  recordKeyUse(keyHash)
  countCall(event, row.id, 'api')

  enforceKeyRateLimit(event, keyHash, row.rateLimit)

  // 🔴 THE PLAN GATE SITS HERE, AT AUTHENTICATION, FOR THE SAME REASON THE RATE
  // LIMIT DOES: it is a property of the ORG the key belongs to, and this is the
  // one place every route the key can reach passes through — including the
  // editor-gated endpoints it reaches as a machine principal below. A per-route
  // check would miss those (KH-964 AC-E1–E3). After the rate limit, so a key
  // hammering past its limit does not also hammer account.
  await requireProvisioningFeature(row.organizationId)

  event.context.provisioning = {
    keyId: row.id,
    organizationId: row.organizationId,
  } satisfies ProvisioningPrincipal

  // 🔴 ALSO a machine principal, for the same reason `sk_` is one: the
  // authorizer is what enforces least privilege, and it can only do that if it is
  // asked. With `auth` set, the existing editor-gated endpoints (write tokens,
  // publish, activate) work unchanged, and the authorizer refuses this key on
  // every project it holds no grant for — which is every project it did not
  // create — and on every `project.admin` operation (AC-D2/AC-D4). Hiding the principal from
  // those call sites instead would have meant duplicating each endpoint, and a
  // second copy of an authorisation path is how the two drift.
  //
  // Done PER REQUEST and never stored, which is what AC-A3 is about. If the
  // actor cannot be established `auth` stays unset and the route answers 401 —
  // the key is still recorded as used, because it WAS presented and accepted.
  await actAsMachine(event, { id: row.id, organizationId: row.organizationId })
}
