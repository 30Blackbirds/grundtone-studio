import { and, eq, gt, inArray } from 'drizzle-orm'
import { readBody, type H3Event } from 'h3'
import { z } from 'zod'
import { db } from '../../db'
import { localLink, localUser } from '../../db/schema'
import { mailConfigured } from '../email'
import {
  addressTakenEmail,
  changeEmailConfirmationEmail,
  emailChangedEmail,
  newAddressEmail,
  type Locale,
} from '../email-templates'
import { forgetAddress } from '../forget-person'
import { assertSameOrigin, parseBody } from '../org-membership-input'
import { requirePerson } from '../require-person'
import { auditAccount } from './account-audit'
import { readOwnAccountsConfig } from './config'
import { refuseOtherPerson, usable, useBody, useLink } from './email-links'
import { guarded, refuse } from './http'
import {
  createLink,
  EMAIL_CHANGE,
  type Tx,
  linkUrl,
  spendLinks,
  type EmailChangePurpose,
} from './links'
import { afterwards, assertMayAsk, assertMayMail, localeOf, mayMail, send } from './mail'
import { refuseCompanyAccount, updatePerson } from './people'
import { lockPerson } from './session'

const requestBody = z.object({ newEmail: z.string().trim().toLowerCase().max(320).email() })

/**
 * Ask to change the address. The current one confirms first, so an open session
 * is not enough to take an account over, and then the new one, so nobody gets
 * an address that is not theirs. Until both have, nothing changes.
 */
export function requestEmailChange(event: H3Event) {
  return guarded('asking for a new address', async () => {
    assertSameOrigin(event)
    const { sub } = requirePerson(event)
    if (!mailConfigured()) refuse(501, 'mail_unavailable', 'This Studio cannot send e-mail')
    const { newEmail } = parseBody(requestBody, await readBody(event))
    assertMayAsk(event)
    const change = await db.transaction(async (tx) => {
      await lockPerson(tx, sub)
      const [me] = await tx
        .select({ id: localUser.id, email: localUser.email })
        .from(localUser)
        .where(eq(localUser.id, sub))
      if (!me) refuseCompanyAccount()
      if (me.email === newEmail) refuse(400, 'same_email', 'That is the current address')
      assertMayMail(event, 'email-from', me.email)
      await spendLinks(tx, sub, EMAIL_CHANGE)
      return { email: me.email, token: await createLink(tx, { ...me, newEmail }, 'email-from') }
    })
    const url = changeUrl('email-from', change.token, newEmail)
    afterwards(event, () =>
      send(change.email, changeEmailConfirmationEmail({ url, newEmail }, localeOf(event))),
    )
    return { status: true }
  })
}

const changeUrl = (purpose: EmailChangePurpose, token: string, email: string) =>
  linkUrl(readOwnAccountsConfig().appUrl, purpose, token, { email })

/** Either of the two links. The answer says what happened: the next mail is on its way, or it is done. */
export async function confirmEmailChange(event: H3Event) {
  const change = await useLink(event, useBody, async (tx, { token }) => {
    const link = await usable(tx, EMAIL_CHANGE, token)
    refuseOtherPerson(event, link)
    const newEmail = link.newEmail!
    if (link.purpose === 'email-from') {
      await spendLinks(tx, link.id, EMAIL_CHANGE)
      return {
        newEmail,
        next: await createLink(tx, { ...link, newEmail }, 'email-to'),
        was: link.email,
      }
    }
    // Someone made an account with it since the mail was sent.
    if (await isTaken(tx, newEmail)) refuse(400, 'link_invalid', 'The link is not valid')
    await updatePerson(tx, link.id, { email: newEmail })
    // Deleting the account later would not find what was sent to this one.
    await forgetAddress(tx, link.id, link.email, { onlyOver: true })
    await spendLinks(tx, link.id)
    // The log gets the address it knew already. It does not say the new one.
    await auditAccount(tx, event, link, 'account.email_changed', {
      actorUserId: link.id,
      actorEmail: link.email,
    })
    return { newEmail, next: null, was: link.email }
  })
  const { newEmail, next, was } = change
  if (!next) {
    if (mailConfigured()) afterwards(event, () => send(was, emailChangedEmail(localeOf(event))))
    return { step: 'changed' as const }
  }
  afterwards(event, () => mailNewAddress(newEmail, next, localeOf(event)))
  return { step: 'sent' as const }
}

/**
 * Only the owner of the new address learns that it has an account: the person
 * who asked gets the same answer, and the same waiting change, either way.
 * The same goes for an address that has had too many of these: others may have
 * asked for it, so a refusal would tell on them.
 */
async function mailNewAddress(newEmail: string, token: string, locale: Locale): Promise<void> {
  if (!mayMail('email-to', newEmail)) return
  if (await isTaken(db, newEmail)) return send(newEmail, addressTakenEmail(locale))
  await send(newEmail, newAddressEmail({ url: changeUrl('email-to', token, newEmail) }, locale))
}

async function isTaken(from: typeof db | Tx, email: string): Promise<boolean> {
  const rows = await from
    .select({ id: localUser.id })
    .from(localUser)
    .where(eq(localUser.email, email))
  return rows.length > 0
}

export interface WaitingChange {
  newEmail: string
  /** Which address has to confirm next. */
  waitingFor: 'current' | 'new'
}

export async function waitingEmailChange(event: H3Event): Promise<WaitingChange | null> {
  const { sub } = requirePerson(event)
  const [row] = await db
    .select({ purpose: localLink.purpose, newEmail: localLink.newEmail })
    .from(localLink)
    .where(
      and(
        eq(localLink.userId, sub),
        inArray(localLink.purpose, EMAIL_CHANGE),
        gt(localLink.expiresAt, new Date()),
      ),
    )
  if (!row?.newEmail) return null
  return { newEmail: row.newEmail, waitingFor: row.purpose === 'email-to' ? 'new' : 'current' }
}

export async function cancelEmailChange(event: H3Event): Promise<void> {
  assertSameOrigin(event)
  const { sub } = requirePerson(event)
  await db.transaction(async (tx) => {
    await lockPerson(tx, sub)
    await spendLinks(tx, sub, EMAIL_CHANGE)
  })
}
