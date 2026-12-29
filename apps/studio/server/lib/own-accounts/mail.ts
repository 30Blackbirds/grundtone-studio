import { getRequestHeader, type H3Event } from 'h3'
import { clientAddress } from '../client-address'
import { email as mail, mailErrorCode } from '../email'
import { localeFromCookieHeader, type Locale, type RenderedEmail } from '../email-templates'
import { SlidingWindowRateLimiter } from '../rate-limit'
import { assertAllowed, failureReason } from './http'
import type { LinkPurpose } from './links'

const WINDOW_MS = 15 * 60 * 1000
const MAILS_PER_EMAIL = 5
const MAILS_PER_ADDRESS = 30
const mailsByEmail = new SlidingWindowRateLimiter(WINDOW_MS)
const mailsByAddress = new SlidingWindowRateLimiter(WINDOW_MS)

/** Counts one request from a network address, and refuses it when there have been too many. */
export function assertMayAsk(event: H3Event): void {
  assertAllowed(event, mailsByAddress.check(clientAddress(event), MAILS_PER_ADDRESS))
}

type MailKind = LinkPurpose | 'sign-up'

/** Counts one e-mail to an address. False when there have been too many. */
export const mayMail = (kind: MailKind, to: string): boolean =>
  mailsByEmail.check(`${kind} ${to}`, MAILS_PER_EMAIL).ok

/** The same, where the person who asks may know. */
export function assertMayMail(event: H3Event, kind: MailKind, to: string): void {
  assertAllowed(event, mailsByEmail.check(`${kind} ${to}`, MAILS_PER_EMAIL))
}

export const localeOf = (event: H3Event): Locale =>
  localeFromCookieHeader(getRequestHeader(event, 'cookie'))

export const send = (to: string, message: RenderedEmail) => mail.send({ to, ...message })

/** Work the caller does not wait for. A failure is logged without the address. */
export function afterwards(event: H3Event, work: () => Promise<void>): void {
  const done = work().catch((err: { code?: string }) => {
    const reason = err.code ? mailErrorCode(err) : failureReason(err)
    console.error('[own-accounts] an e-mail was not sent:', reason)
  })
  event.waitUntil?.(done)
}
