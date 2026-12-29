import { isAPIError } from 'better-auth/api'
import { eq } from 'drizzle-orm'
import { readBody, type H3Event } from 'h3'
import { z } from 'zod'
import { db } from '../../db'
import { localAccount, localUser } from '../../db/schema'
import { clientAddress } from '../client-address'
import { holdPerson } from '../hold-person'
import { assertSameOrigin, parseBody } from '../org-membership-input'
import { SlidingWindowRateLimiter } from '../rate-limit'
import { assertAllowed, guarded, refuse } from './http'
import { accountLibrary } from './library'
import { openSession } from './session'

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

/** Someone who has shown that the address is theirs starts from zero again. */
export function forgetTries(email: string): void {
  byEmail.reset(email)
}

/**
 * Sign in with e-mail and password. The answer never tells whether an address
 * has an account: a wrong password and an unknown address look the same, and
 * both count towards the same limits.
 */
export function signInWithPassword(event: H3Event) {
  return guarded('sign-in', async () => {
    assertSameOrigin(event)
    const { email, password } = parseBody(credentials, await readBody(event))
    assertAllowed(event, byAddress.check(clientAddress(event), TRIES_PER_ADDRESS))
    assertAllowed(event, byEmail.check(email, TRIES_PER_EMAIL))

    const [checked] = await db
      .select({ hash: localAccount.password })
      .from(localAccount)
      .innerJoin(localUser, eq(localUser.id, localAccount.userId))
      .where(eq(localUser.email, email))
    const known = await checkPassword(email, password)
    const answer = await db.transaction(async (tx) => {
      await holdPerson(tx, known.id)
      const [now] = await tx
        .select({
          hash: localAccount.password,
          id: localUser.id,
          email: localUser.email,
          emailVerified: localUser.emailVerified,
          name: localUser.name,
        })
        .from(localAccount)
        .innerJoin(localUser, eq(localUser.id, localAccount.userId))
        .where(eq(localAccount.userId, known.id))
      // The password or the address was changed while this one was being checked.
      if (!now || now.hash !== checked?.hash || now.email !== email) wrongPassword()
      return openSession(event, tx, now)
    })
    forgetTries(email)
    return answer
  })
}

function wrongPassword(): never {
  refuse(401, 'invalid_credentials', 'Wrong e-mail or password')
}

async function checkPassword(email: string, password: string) {
  try {
    const { user } = await accountLibrary().api.signInEmail({ body: { email, password } })
    return user
  } catch (err) {
    if (!isAPIError(err)) throw err
    if (err.body?.code === 'EMAIL_NOT_VERIFIED')
      refuse(403, 'email_unverified', 'Confirm your e-mail address first')
    if (err.body?.code === 'INVALID_EMAIL_OR_PASSWORD') wrongPassword()
    throw err
  }
}
