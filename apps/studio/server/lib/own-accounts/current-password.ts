import { verifyPassword } from 'better-auth/crypto'
import { eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { z } from 'zod'
import { db } from '../../db'
import { localAccount } from '../../db/schema'
import { SlidingWindowRateLimiter } from '../rate-limit'
import { assertAllowed, refuse } from './http'
import { lockPerson } from './session'
import type { Tx } from './links'

const TRIES = 10
const triesByPerson = new SlidingWindowRateLimiter(15 * 60 * 1000)

/** Someone who has chosen a new password through a link starts from zero again. */
export function forgetWrongPasswords(userId: string): void {
  triesByPerson.reset(userId)
}

export const currentPassword = z.string().min(1).max(128)

/**
 * Runs a change that needs the person's password, in a transaction that holds
 * the person. A session left open on a shared computer is not enough for it.
 */
export async function withPassword<T>(
  event: H3Event,
  userId: string,
  password: string,
  run: (tx: Tx) => Promise<T>,
): Promise<T> {
  assertAllowed(event, triesByPerson.check(userId, TRIES))
  const checked = await passwordHash(db, userId)
  if (!checked || !(await verifyPassword({ hash: checked, password }))) wrongPassword()
  return db.transaction(async (tx) => {
    await lockPerson(tx, userId)
    // The password was changed while this one was being checked.
    if ((await passwordHash(tx, userId)) !== checked) wrongPassword()
    triesByPerson.reset(userId)
    return run(tx)
  })
}

async function passwordHash(from: typeof db | Tx, userId: string): Promise<string | null> {
  const [row] = await from
    .select({ hash: localAccount.password })
    .from(localAccount)
    .where(eq(localAccount.userId, userId))
  return row?.hash ?? null
}

function wrongPassword(): never {
  refuse(403, 'wrong_password', 'The current password is wrong')
}
