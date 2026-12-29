import { AuthConfigError, parseUrl, sessionCookie } from '../oidc/config'
import type { SessionConfig } from '../session-config'

// Settings of Studio's own accounts (AUTH_MODE=local). See
// docs/design/own-accounts.md.

export const MIN_PASSWORD_LENGTH = 12

const HOUR = 60 * 60 * 1000

export interface OwnAccountsConfig {
  appUrl: string
  /** The library requires it, for its own signatures. Studio's links do not use it. */
  secret: string
  signUp: SignUpPolicy
}

/** `invite`: only someone with an invitation can make an account. `open`: anyone can. */
export type SignUpPolicy = 'invite' | 'open'

export function signUpPolicy(env: NodeJS.ProcessEnv = process.env): SignUpPolicy {
  const raw = env.SIGN_UP?.trim()
  if (!raw || raw === 'invite') return 'invite'
  if (raw === 'open') return 'open'
  throw new AuthConfigError('SIGN_UP must be invite or open')
}

export function readOwnAccountsConfig(env: NodeJS.ProcessEnv = process.env): OwnAccountsConfig {
  if (env.AUTHORIZER !== 'local') {
    throw new AuthConfigError(
      "AUTH_MODE=local requires AUTHORIZER=local: roles live in Studio's own database",
    )
  }
  const secret = env.AUTH_SECRET?.trim() ?? ''
  if (secret.length < 32) {
    throw new AuthConfigError(
      'AUTH_SECRET is required and must be at least 32 characters; make one with: openssl rand -base64 32',
    )
  }
  return { appUrl: appOrigin(env), secret, signUp: signUpPolicy(env) }
}

function appOrigin(env: NodeJS.ProcessEnv): string {
  const raw = env.NUXT_PUBLIC_APP_URL?.trim()
  if (!raw) throw new AuthConfigError('NUXT_PUBLIC_APP_URL is required')
  return parseUrl('NUXT_PUBLIC_APP_URL', raw).origin
}

export function ownSessionConfig(env: NodeJS.ProcessEnv): Omit<SessionConfig, 'companyIssuer'> {
  return {
    // Its own name, so a company session does not live on after a change of mode.
    cookie: sessionCookie(appOrigin(env), 'studio_account_session'),
    sessionIdleMs: 8 * HOUR,
    sessionMaxMs: 7 * 24 * HOUR,
    // Nobody can sign in here with an unconfirmed address, so nothing turns it off.
    requireEmailVerified: true,
  }
}
