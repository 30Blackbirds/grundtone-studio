import { getCookie, type H3Event } from 'h3'
import { failureReason } from '../own-accounts/http'
import { readSessionConfig } from '../session-config'
import { resolveSession } from './sessions'

export interface StudioActor {
  sub: string
  tenant: string | null
  email?: string
}

/**
 * The actor for a request in AUTH_MODE oidc or local, from the session cookie, or null.
 * Loaded lazily by the auth middleware so that nothing here (and so no
 * database connection) is touched in better-auth mode.
 */
export async function authenticateStudioSession(event: H3Event): Promise<StudioActor | null> {
  const cfg = readSessionConfig()
  const token = getCookie(event, cfg.cookie.name)
  if (!token) return null
  const { db } = await import('~~/server/db')
  try {
    const user = await resolveSession(db, cfg, token)
    if (!user) return null
    return {
      sub: user.userId,
      tenant: user.activeOrganizationId,
      ...(user.email ? { email: user.email } : {}),
    }
  } catch (err) {
    // A database failure is not "signed out" for the user, but this layer only
    // decides who the actor is: nothing is granted, and the route guards answer.
    console.error('[oidc] session lookup failed:', failureReason(err))
    return null
  }
}
