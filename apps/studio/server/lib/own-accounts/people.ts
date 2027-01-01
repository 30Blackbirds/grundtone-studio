import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { appUser, clientMember, localUser, projectMember } from '../../db/schema'
import { refuse } from './http'
import { findLinkUser, type FoundUser, type Tx } from './links'

/**
 * The person at an address, made when there is nobody. A new person is
 * unconfirmed, has access to nothing and has no password: only a link sent to
 * the address gives one, so nobody can prepare an account for someone else and
 * know its password. Null when the person is disabled.
 */
export async function findOrCreatePerson(
  tx: Tx,
  input: { email: string; name?: string },
): Promise<FoundUser | null> {
  const { email, name } = input
  const id = randomUUID()
  await tx.insert(appUser).values({ id, email, name: name ?? email })
  const made = await tx
    .insert(localUser)
    .values({ id, email, name: name ?? email })
    .onConflictDoNothing({ target: localUser.email })
    .returning({ id: localUser.id })
  if (made.length > 0) return { id, email, emailVerified: false, hasPassword: false }
  await tx.delete(appUser).where(eq(appUser.id, id))

  const known = await findLinkUser(tx, email)
  // Until the address is confirmed, whoever asked last decides the name.
  if (known && name)
    await tx
      .update(localUser)
      .set({ name })
      .where(and(eq(localUser.id, known.id), eq(localUser.emailVerified, false)))
  return known
}

/** Whether the person can sign in without choosing a password first. */
export const isReady = (user: FoundUser): boolean => user.emailVerified && user.hasPassword

/** False for someone who signs in at the company: this person has no password in Studio. */
export async function hasOwnAccount(from: Pick<Tx, 'select'>, id: string): Promise<boolean> {
  const rows = await from.select({ id: localUser.id }).from(localUser).where(eq(localUser.id, id))
  return rows.length > 0
}

export function refuseCompanyAccount(): never {
  refuse(403, 'company_account', 'The company manages this')
}

/** A new name or address, everywhere Studio shows the person as they are now. */
export async function updatePerson(
  tx: Tx,
  id: string,
  change: { name: string } | { email: string },
): Promise<void> {
  await tx.update(appUser).set(change).where(eq(appUser.id, id))
  await tx
    .update(localUser)
    .set({ ...change, updatedAt: new Date() })
    .where(eq(localUser.id, id))
  const shown = 'name' in change ? { memberName: change.name } : { memberEmail: change.email }
  await tx.update(projectMember).set(shown).where(eq(projectMember.userId, id))
  await tx.update(clientMember).set(shown).where(eq(clientMember.userId, id))
}
