import { createError, getCookie, type H3Event } from 'h3'
import { ownsIdentity } from './oidc/config'
import { requirePerson } from './require-person'
import { readSessionConfig } from './session-config'

/** The caller and their session, where Studio keeps the sessions itself. */
export function requireOwnSession(event: H3Event) {
  const { sub } = requirePerson(event)
  if (!ownsIdentity()) {
    throw createError({
      statusCode: 501,
      statusMessage: 'Sessions are kept by the auth service',
      data: { code: 'not_supported' },
    })
  }
  const cfg = readSessionConfig()
  return { userId: sub, cfg, token: getCookie(event, cfg.cookie.name) }
}
