import { eq } from 'drizzle-orm'
import type { Db } from '../db'
import { appUser } from '../db/schema'

/**
 * Waits for, and then holds off, whatever else changes this person's access,
 * until the transaction ends. False when the person is gone or disabled.
 *
 * Take it before any other lock, and in everything that gives a person a role:
 * the member tables do not point at the person, so a role given while the
 * account is being deleted would otherwise be left to nobody.
 */
export async function holdPerson(tx: Pick<Db, 'select'>, userId: string): Promise<boolean> {
  const [person] = await tx
    .select({ disabledAt: appUser.disabledAt })
    .from(appUser)
    .where(eq(appUser.id, userId))
    .for('update')
  return person !== undefined && !person.disabledAt
}
