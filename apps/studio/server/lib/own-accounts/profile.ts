import { hashPassword } from 'better-auth/crypto'
import { eq } from 'drizzle-orm'
import { getCookie, readBody, type H3Event } from 'h3'
import { z } from 'zod'
import { db } from '../../db'
import { appUser, localAccount } from '../../db/schema'
import { mailConfigured } from '../email'
import { passwordChangedEmail } from '../email-templates'
import { endOtherSessions } from '../oidc/sessions'
import { assertSameOrigin, parseBody } from '../org-membership-input'
import { requirePerson } from '../require-person'
import { readSessionConfig } from '../session-config'
import { auditAccount } from './account-audit'
import { MIN_PASSWORD_LENGTH } from './config'
import { currentPassword, withPassword } from './current-password'
import { guarded, refuse } from './http'
import { spendLinks } from './links'
import { afterwards, localeOf, send } from './mail'
import { hasOwnAccount, refuseCompanyAccount, updatePerson } from './people'

const nameBody = z.object({ name: z.string().trim().min(1).max(200) })
const passwordBody = z.object({ currentPassword, newPassword: z.string().max(128) })

export function changeName(event: H3Event) {
  return guarded('changing a name', async () => {
    assertSameOrigin(event)
    const { sub } = requirePerson(event)
    const { name } = parseBody(nameBody, await readBody(event))
    if (!(await hasOwnAccount(db, sub))) refuseCompanyAccount()
    await db.transaction((tx) => updatePerson(tx, sub, { name }))
    return { status: true }
  })
}

/** A new password from someone who knows the current one. Only this session goes on. */
export function changePassword(event: H3Event) {
  return guarded('changing a password', async () => {
    assertSameOrigin(event)
    const { sub } = requirePerson(event)
    const input = parseBody(passwordBody, await readBody(event))
    if (input.newPassword.length < MIN_PASSWORD_LENGTH)
      refuse(400, 'password_too_short', `Use at least ${MIN_PASSWORD_LENGTH} characters`)
    if (!(await hasOwnAccount(db, sub))) refuseCompanyAccount()
    const password = await hashPassword(input.newPassword)
    const email = await withPassword(event, sub, input.currentPassword, async (tx) => {
      await tx
        .update(localAccount)
        .set({ password, updatedAt: new Date() })
        .where(eq(localAccount.userId, sub))
      await endOtherSessions(tx, sub, getCookie(event, readSessionConfig().cookie.name))
      await spendLinks(tx, sub)
      const [me] = await tx
        .select({ email: appUser.email })
        .from(appUser)
        .where(eq(appUser.id, sub))
      const address = me!.email!
      await auditAccount(tx, event, { id: sub, email: address }, 'account.password_changed', {
        actorUserId: sub,
        actorEmail: address,
      })
      return address
    })
    if (mailConfigured())
      afterwards(event, () => send(email, passwordChangedEmail(localeOf(event))))
    return { status: true }
  })
}
