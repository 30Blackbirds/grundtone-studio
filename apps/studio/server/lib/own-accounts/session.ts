import { and, eq, isNull } from 'drizzle-orm'
import { getCookie, setCookie, type H3Event } from 'h3'
import type { Db } from '../../db'
import { appUser } from '../../db/schema'
import { createSession, destroySession } from '../oidc/sessions'
import { readSessionConfig } from '../session-config'
import { refuse } from './http'
import type { Tx } from './links'

/**
 * Waits for, and then holds off, whatever else changes this person's access.
 * A session opened while a new password is being saved would otherwise survive
 * it. Everything here takes this lock before any other.
 */
export async function lockPerson(tx: Tx, userId: string): Promise<void> {
  await tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.id, userId)).for('update')
}

/** Opens a Studio session for a person who has shown who they are, in the transaction that checked it. */
export async function openSession(
  event: H3Event,
  tx: Tx,
  known: { id: string; email: string; emailVerified: boolean; name?: string },
) {
  // Refreshed at every sign-in, as the OIDC claims are.
  const [user] = await tx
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
  const db = tx as unknown as Db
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
