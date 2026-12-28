import { isAPIError } from 'better-auth/api'
import { and, eq, isNull } from 'drizzle-orm'
import { createError, getCookie, isError, readBody, setCookie, setHeader, type H3Event } from 'h3'
import { z } from 'zod'
import { db } from '../../db'
import { appUser } from '../../db/schema'
import { clientAddress } from '../client-address'
import { createSession, destroySession } from '../oidc/sessions'
import { assertSameOrigin, parseBody } from '../org-membership-input'
import { SlidingWindowRateLimiter, type RateLimitResult } from '../rate-limit'
import { readSessionConfig } from '../session-config'
import { accountLibrary } from './library'

const WINDOW_MS = 15 * 60 * 1000
const TRIES_PER_EMAIL = 10
const TRIES_PER_ADDRESS = 60
// Two limiters, so a flood of made-up e-mails cannot push network addresses out.
const byEmail = new SlidingWindowRateLimiter(WINDOW_MS)
const byAddress = new SlidingWindowRateLimiter(WINDOW_MS)

const credentials = z.object({
  email: z.string().trim().toLowerCase().max(320).email(),
  password: z.string().min(1).max(128),
})

function refuse(statusCode: number, code: string, statusMessage: string): never {
  throw createError({ statusCode, statusMessage, data: { code } })
}

function assertAllowed(event: H3Event, limit: RateLimitResult): void {
  if (limit.ok) return
  setHeader(event, 'Retry-After', Math.ceil((limit.resetAt - Date.now()) / 1000))
  refuse(429, 'too_many_attempts', 'Too many attempts')
}

/**
 * Sign in with e-mail and password. The answer never tells whether an address
 * has an account: a wrong password and an unknown address look the same, and
 * both count towards the same limits.
 */
export async function signInWithPassword(event: H3Event) {
  try {
    return await trySignIn(event)
  } catch (err) {
    if (isError(err)) throw err
    // A failed query carries its values, here a person's address: log the
    // reason only.
    const { cause } = err as { cause?: { code?: string } }
    console.error('[own-accounts] sign-in failed:', cause?.code ?? (err as Error).name)
    refuse(503, 'unavailable', 'Sign-in does not work right now')
  }
}

async function trySignIn(event: H3Event) {
  assertSameOrigin(event)
  const { email, password } = parseBody(credentials, await readBody(event))
  assertAllowed(event, byAddress.check(clientAddress(event), TRIES_PER_ADDRESS))
  assertAllowed(event, byEmail.check(email, TRIES_PER_EMAIL))

  const known = await checkPassword(email, password)
  byEmail.reset(email)

  // Refreshed at every sign-in, as the OIDC claims are.
  const [user] = await db
    .update(appUser)
    .set({
      email: known.email,
      emailVerified: known.emailVerified,
      name: known.name,
      lastLoginAt: new Date(),
    })
    .where(and(eq(appUser.id, known.id), isNull(appUser.disabledAt)))
    .returning({
      id: appUser.id,
      email: appUser.email,
      emailVerified: appUser.emailVerified,
      name: appUser.name,
    })
  if (!user) refuse(403, 'account_disabled', 'This account is disabled')

  const cfg = readSessionConfig()
  await destroySession(db, getCookie(event, cfg.cookie.name))
  const session = await createSession(db, cfg, { userId: user.id, idToken: null })
  setCookie(event, cfg.cookie.name, session.token, {
    httpOnly: true,
    secure: cfg.cookie.secure,
    sameSite: 'lax',
    path: '/',
    expires: session.expiresAt,
  })
  return { redirect: false, user: { ...user, image: null } }
}

async function checkPassword(email: string, password: string) {
  try {
    const { user } = await accountLibrary().api.signInEmail({ body: { email, password } })
    return user
  } catch (err) {
    if (!isAPIError(err)) throw err
    if (err.body?.code === 'EMAIL_NOT_VERIFIED')
      refuse(403, 'email_unverified', 'Confirm your e-mail address first')
    if (err.body?.code === 'INVALID_EMAIL_OR_PASSWORD')
      refuse(401, 'invalid_credentials', 'Wrong e-mail or password')
    throw err
  }
}
