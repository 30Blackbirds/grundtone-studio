import { eq } from 'drizzle-orm'
import { deleteCookie, readBody, type H3Event } from 'h3'
import { z } from 'zod'
import { REDACTED_EMAIL } from '~~/lib/deleted-person'
import { db } from '../db'
import { appUser, orgMember } from '../db/schema'
import { forgetAddress, forgetPerson } from './forget-person'
import { organizationsOnlyOwnedBy } from './oidc/sessions'
import { assertSameOrigin, parseBody } from './org-membership-input'
import { auditAccount } from './own-accounts/account-audit'
import { currentPassword, withPassword } from './own-accounts/current-password'
import { guarded, refuse } from './own-accounts/http'
import type { Tx } from './own-accounts/links'
import { hasOwnAccount } from './own-accounts/people'
import { lockPerson } from './own-accounts/session'
import { requirePerson } from './require-person'
import { readSessionConfig } from './session-config'

/**
 * The signed-in person deletes their account (AUTH_MODE oidc or local). With an
 * own account the password is needed. With company sign-in Studio has none to
 * ask for, and only Studio's data goes: the company account is not Studio's.
 */
export function deleteOwnAccount(event: H3Event) {
  return guarded('deleting an account', async () => {
    assertSameOrigin(event)
    const { sub } = requirePerson(event)
    if (await hasOwnAccount(db, sub)) {
      const { password } = parseBody(z.object({ password: currentPassword }), await readBody(event))
      await withPassword(event, sub, password, (tx) => erase(tx, event, sub))
    } else {
      await db.transaction(async (tx) => {
        await lockPerson(tx, sub)
        await erase(tx, event, sub)
      })
    }
    const { cookie } = readSessionConfig()
    deleteCookie(event, cookie.name, { path: '/', secure: cookie.secure })
    return { success: true }
  })
}

async function erase(tx: Tx, event: H3Event, userId: string): Promise<void> {
  if ((await organizationsOnlyOwnedBy(tx, userId)).length > 0)
    refuse(409, 'last_owner', 'An organisation would be left without an owner')
  await auditAccount(tx, event, { id: userId }, 'account.deleted', {
    actorUserId: userId,
    actorEmail: REDACTED_EMAIL,
  })
  await forgetPerson(tx, userId)
  const [person] = await tx
    .select({ email: appUser.email, emailVerified: appUser.emailVerified })
    .from(appUser)
    .where(eq(appUser.id, userId))
  // An unconfirmed address may be someone else's.
  if (person?.email && person.emailVerified) await forgetAddress(tx, userId, person.email)
  await tx.delete(orgMember).where(eq(orgMember.userId, userId))
  // Takes sessions, password, links and sign-in identities along.
  await tx.delete(appUser).where(eq(appUser.id, userId))
}
