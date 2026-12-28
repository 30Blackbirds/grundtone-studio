import type { H3Event } from 'h3'
import { authorizerKind } from './runtime-flags'

/**
 * Let the rest of the request act as an API key: `machine:{keyId}` in
 * `event.context.auth`. Call it only with a key that was looked up and accepted.
 *
 * What the key may do is decided afterwards by the authorizer, from the key's
 * grant on each project. Being the actor gives nothing by itself.
 *
 *   local  the grants are in Studio's own database, so the key id is enough
 *   pdp    the permissions service reads the actor from a token, which the auth
 *          service issues for the key. If that fails the actor stays unset and
 *          the route guard answers 401.
 *
 * Runs per request and keeps nothing, so a revoked key is out on the next one.
 */
export async function actAsMachine(
  event: H3Event,
  key: { id: string; organizationId: string },
): Promise<void> {
  if (authorizerKind(process.env.AUTHORIZER) === 'pdp') {
    const token = await exchangeForToken(key)
    if (!token) return
    event.context.authToken = token
  }
  event.context.auth = { sub: `machine:${key.id}`, tenant: key.organizationId }
}

async function exchangeForToken(key: {
  id: string
  organizationId: string
}): Promise<string | null> {
  const authUrl = process.env.AUTH_INTERNAL_URL ?? process.env.AUTH_ISSUER
  const serviceSecret = process.env.MACHINE_TOKEN_SERVICE_SECRET
  if (!authUrl || !serviceSecret) return null
  try {
    const res = await $fetch<{ token: string }>(`${authUrl}/api/auth/machine-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${serviceSecret}` },
      body: { keyId: key.id, org: key.organizationId },
    })
    return res.token
  } catch {
    return null
  }
}
