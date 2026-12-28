import { ownSessionConfig } from './own-accounts/config'
import { authMode, oidcSessionCookie, readOidcConfig } from './oidc/config'

/** What Studio's own sessions need to know, in each mode that has them. */
export interface SessionConfig {
  cookie: { name: string; secure: boolean }
  /** A session ends after this long without a request. */
  sessionIdleMs: number
  /** A session ends this long after sign-in, however active. */
  sessionMaxMs: number
  /** Whether an address must be confirmed before it can match an invitation. */
  requireEmailVerified: boolean
}

export function readSessionConfig(env: NodeJS.ProcessEnv = process.env): SessionConfig {
  if (authMode(env) === 'local') return ownSessionConfig(env)
  const cfg = readOidcConfig(env)
  return {
    cookie: oidcSessionCookie(cfg),
    sessionIdleMs: cfg.sessionIdleMs,
    sessionMaxMs: cfg.sessionMaxMs,
    requireEmailVerified: cfg.requireEmailVerified,
  }
}
