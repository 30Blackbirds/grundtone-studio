import { randomUUID } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { appUser, localAccount, localUser } from '~~/server/db/schema'
import type { db as Database } from '~~/server/db'

/** A person with a password, as sign-up will create one. */
export async function insertOwnAccount(
  db: typeof Database,
  input: { email: string; password: string; name?: string; emailVerified?: boolean },
): Promise<string> {
  const id = randomUUID()
  const name = input.name ?? 'Joan Jett'
  const emailVerified = input.emailVerified ?? true
  await db.insert(appUser).values({ id, email: input.email, emailVerified, name })
  await db.insert(localUser).values({ id, email: input.email, emailVerified, name })
  await db.insert(localAccount).values({
    id: randomUUID(),
    userId: id,
    accountId: id,
    providerId: 'credential',
    password: await hashPassword(input.password),
  })
  return id
}
