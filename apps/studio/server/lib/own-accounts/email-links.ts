import { hashPassword } from 'better-auth/crypto'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { getRequestHeader, readBody, type H3Event } from 'h3'
import { z } from 'zod'
import { isSafeRelativePath } from '~~/lib/verify-flow'
import { db } from '../../db'
import { appSession, appUser, localAccount, localUser } from '../../db/schema'
import { clientAddress } from '../client-address'
import { email as mail, mailConfigured, mailErrorCode } from '../email'
import {
  confirmAccountEmail,
  localeFromCookieHeader,
  magicLinkEmail,
  passwordChangedEmail,
  resetPasswordEmail,
  type Locale,
  type RenderedEmail,
} from '../email-templates'
import { assertSameOrigin, parseBody } from '../org-membership-input'
import { SlidingWindowRateLimiter } from '../rate-limit'
import { auditAccount } from './account-audit'
import { MIN_PASSWORD_LENGTH, readOwnAccountsConfig } from './config'
import { assertAllowed, failureReason, guarded, refuse } from './http'
import {
  createLink,
  findLinkUser,
  linkUrl,
  openLink,
  spendLinks,
  type LinkPurpose,
  type LinkUser,
  type Tx,
} from './links'
import { openSession } from './session'
import { forgetTries } from './sign-in'

const WINDOW_MS = 15 * 60 * 1000
const MAILS_PER_EMAIL = 5
const MAILS_PER_ADDRESS = 30
const USES_PER_ADDRESS = 60
const mailsByEmail = new SlidingWindowRateLimiter(WINDOW_MS)
const mailsByAddress = new SlidingWindowRateLimiter(WINDOW_MS)
const usesByAddress = new SlidingWindowRateLimiter(WINDOW_MS)

const requestBody = z.object({
  email: z.string().trim().toLowerCase().max(320).email(),
  callbackURL: z.string().max(2000).optional(),
})
const useBody = z.object({ token: z.string().min(1).max(256) })
const passwordBody = useBody.extend({ newPassword: z.string().max(128) })

/**
 * Ask for a link by e-mail. The answer is the same whether the address has an
 * account or not, and it is given before the account is looked up, so the time
 * it takes tells nothing either.
 */
export function requestLink(event: H3Event, purpose: LinkPurpose) {
  return guarded('asking for a link', async () => {
    assertSameOrigin(event)
    if (!mailConfigured()) refuse(501, 'mail_unavailable', 'This Studio cannot send e-mail')
    const { email, callbackURL } = parseBody(requestBody, await readBody(event))
    assertAllowed(event, mailsByAddress.check(clientAddress(event), MAILS_PER_ADDRESS))
    assertAllowed(event, mailsByEmail.check(`${purpose} ${email}`, MAILS_PER_EMAIL))

    const next = isSafeRelativePath(callbackURL) ? callbackURL : undefined
    afterwards(event, () => mailLink(email, purpose, localeOf(event), next))
    return { status: true }
  })
}

async function mailLink(email: string, asked: LinkPurpose, locale: Locale, next?: string) {
  const user = await findLinkUser(db, email)
  if (!user) return
  if (asked === 'confirm' && user.emailVerified) return
  // A sign-in link must not confirm the address by the way: the account may
  // have been made by someone else, who knows its password. The confirmation
  // e-mail says so and asks.
  const purpose = asked === 'sign-in' && !user.emailVerified ? 'confirm' : asked

  const token = await createLink(db, user, purpose)
  const url = linkUrl(readOwnAccountsConfig().appUrl, purpose, token, {
    email: purpose === 'confirm' ? user.email : undefined,
    next: purpose === 'password' ? undefined : next,
  })
  const render = {
    confirm: confirmAccountEmail,
    password: resetPasswordEmail,
    'sign-in': magicLinkEmail,
  }
  await send(user.email, render[purpose]({ url }, locale))
}

/** Confirm an address. Opens no session: the link proves the address, not the person. */
export function confirmEmail(event: H3Event) {
  return useLink(event, useBody, async (tx, { token }) => {
    const user = await usable(tx, 'confirm', token)
    refuseOtherPerson(event, user)
    await markConfirmed(tx, user.id)
    await spendLinks(tx, user.id, 'confirm')
    return { status: true }
  })
}

/** Sign in with a link. */
export async function signInWithLink(event: H3Event) {
  const { email, answer } = await useLink(event, useBody, async (tx, { token }) => {
    const user = await usable(tx, 'sign-in', token)
    refuseOtherPerson(event, user)
    await spendLinks(tx, user.id, 'sign-in')
    return { email: user.email, answer: await openSession(event, tx, user) }
  })
  forgetTries(email)
  return answer
}

/** Nobody is moved from their own account to another by following a link. */
function refuseOtherPerson(event: H3Event, user: LinkUser): void {
  const signedIn = event.context.auth?.sub
  if (signedIn && signedIn !== user.id)
    refuse(409, 'link_wrong_account', 'The link belongs to another account')
}

/** Choose a new password. Every session and every other link of the person ends. */
export async function resetPassword(event: H3Event) {
  const user = await useLink(event, passwordBody, async (tx, { token, newPassword }) => {
    if (newPassword.length < MIN_PASSWORD_LENGTH)
      refuse(400, 'password_too_short', `Use at least ${MIN_PASSWORD_LENGTH} characters`)
    const found = await usable(tx, 'password', token)
    const password = await hashPassword(newPassword)
    await tx
      .insert(localAccount)
      .values({
        id: randomUUID(),
        userId: found.id,
        accountId: found.id,
        providerId: 'credential',
        password,
      })
      .onConflictDoUpdate({
        target: [localAccount.userId, localAccount.providerId],
        set: { password, updatedAt: new Date() },
      })
    // The link came to the address, and the old password is gone.
    await markConfirmed(tx, found.id)
    await tx.delete(appSession).where(eq(appSession.userId, found.id))
    await spendLinks(tx, found.id)
    await auditAccount(tx, event, found, 'account.password_changed', {
      actorUserId: found.id,
      actorEmail: found.email,
    })
    return found
  })
  forgetTries(user.email)
  if (mailConfigured())
    afterwards(event, () => send(user.email, passwordChangedEmail(localeOf(event))))
  return { status: true }
}

function useLink<B extends z.ZodTypeAny, T>(
  event: H3Event,
  body: B,
  run: (tx: Tx, input: z.infer<B>) => Promise<T>,
): Promise<T> {
  return guarded('using a link', async () => {
    assertSameOrigin(event)
    const input = parseBody(body, await readBody(event))
    assertAllowed(event, usesByAddress.check(clientAddress(event), USES_PER_ADDRESS))
    return db.transaction((tx) => run(tx, input))
  })
}

async function usable(tx: Tx, purpose: LinkPurpose, token: string): Promise<LinkUser> {
  const user = await openLink(tx, purpose, token)
  if (user === 'expired') refuse(400, 'link_expired', 'The link has expired')
  if (user === 'unknown') refuse(400, 'link_invalid', 'The link is not valid')
  return user
}

async function markConfirmed(tx: Tx, userId: string): Promise<void> {
  const confirmed = { emailVerified: true }
  await tx.update(localUser).set(confirmed).where(eq(localUser.id, userId))
  await tx.update(appUser).set(confirmed).where(eq(appUser.id, userId))
}

const localeOf = (event: H3Event): Locale =>
  localeFromCookieHeader(getRequestHeader(event, 'cookie'))

const send = (to: string, message: RenderedEmail) => mail.send({ to, ...message })

/** Work the caller does not wait for. A failure is logged without the address. */
function afterwards(event: H3Event, work: () => Promise<void>): void {
  const done = work().catch((err: { code?: string }) => {
    const reason = err.code ? mailErrorCode(err) : failureReason(err)
    console.error('[own-accounts] an e-mail was not sent:', reason)
  })
  event.waitUntil?.(done)
}
