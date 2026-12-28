import { eq } from 'drizzle-orm'
import { createError } from 'h3'
import type { AuthActor } from '../middleware/auth'
import { ownsIdentity } from './oidc/config'
import { readSessionConfig } from './session-config'

/**
 * Refuse everyone but the person an invitation was sent to. Holding the link is
 * not enough: the signed-in address must be the invited one.
 *
 * When Studio owns the accounts, the identity provider must also have confirmed that address
 * (unless OIDC_REQUIRE_EMAIL_VERIFIED is off), the same rule as for organisation
 * invitations. In better-auth mode the auth service owns that question.
 */
export async function assertInvitee(actor: AuthActor, invitedEmail: string): Promise<void> {
  if (actor.email?.toLowerCase() !== invitedEmail.toLowerCase()) {
    throw createError({ statusCode: 403, statusMessage: 'Invitation is for a different email' })
  }
  if (ownsIdentity()) await assertConfirmedAddress(actor.sub)
}

// Loaded only in oidc mode: these tables are empty in better-auth mode.
async function assertConfirmedAddress(userId: string): Promise<void> {
  if (!readSessionConfig().requireEmailVerified) return
  const { db } = await import('../db')
  const { appUser } = await import('../db/schema')
  const [user] = await db
    .select({ emailVerified: appUser.emailVerified })
    .from(appUser)
    .where(eq(appUser.id, userId))
  if (user?.emailVerified) return
  const { LocalOrgError } = await import('./local-orgs')
  const { toHttp } = await import('./org-membership-local')
  toHttp(new LocalOrgError('email_unverified'))
}
