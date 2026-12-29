import { createHash, randomBytes } from 'node:crypto'
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import type { Db } from '../../db'
import { appUser, localAccount, localLink, localUser } from '../../db/schema'
import { holdPerson } from '../hold-person'

// One-time links in e-mail. The library's own links are not used: its
// confirmation link is a signed token that works until it expires, however
// often it is opened. Here every link is a row that is deleted when it is used,
// and the row holds only a hash.

/** `email-from` goes to the current address and `email-to` to the new one, in that order. */
export type LinkPurpose = 'confirm' | 'password' | 'sign-in' | EmailChangePurpose
export type EmailChangePurpose = 'email-from' | 'email-to'
export const EMAIL_CHANGE: EmailChangePurpose[] = ['email-from', 'email-to']

const MINUTE = 60 * 1000
export const LINK_TTL_MS: Record<LinkPurpose, number> = {
  confirm: 24 * 60 * MINUTE,
  password: 60 * MINUTE,
  'sign-in': 10 * MINUTE,
  'email-from': 60 * MINUTE,
  'email-to': 24 * 60 * MINUTE,
}
/** An expired link is kept this long, so it can say that it expired. */
const KEEP_EXPIRED_MS = 7 * 24 * 60 * MINUTE

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export interface LinkUser {
  id: string
  email: string
  emailVerified: boolean
}

export interface OpenedLink extends LinkUser {
  purpose: LinkPurpose
  newEmail: string | null
}

export interface FoundUser extends LinkUser {
  hasPassword: boolean
}

const hash = (token: string): string => createHash('sha256').update(token).digest('hex')

/** The person with an own account at this address, unless they are disabled. */
export async function findLinkUser(db: Db | Tx, email: string): Promise<FoundUser | null> {
  const [user] = await db
    .select({
      id: localUser.id,
      email: localUser.email,
      emailVerified: localUser.emailVerified,
      password: localAccount.password,
    })
    .from(localUser)
    .leftJoin(localAccount, eq(localAccount.userId, localUser.id))
    .innerJoin(appUser, eq(appUser.id, localUser.id))
    .where(and(eq(localUser.email, email), isNull(appUser.disabledAt)))
  if (!user) return null
  const { password, ...known } = user
  return { ...known, hasPassword: Boolean(password) }
}

/** A new link token. It is returned once and never stored. */
export async function createLink(
  db: Db | Tx,
  user: Pick<LinkUser, 'id' | 'email'> & { newEmail?: string },
  purpose: LinkPurpose,
  now = new Date(),
): Promise<string> {
  await db
    .delete(localLink)
    .where(lt(localLink.expiresAt, new Date(now.getTime() - KEEP_EXPIRED_MS)))
  const token = randomBytes(32).toString('base64url')
  await db.insert(localLink).values({
    tokenHash: hash(token),
    userId: user.id,
    purpose,
    email: user.email,
    newEmail: user.newEmail,
    createdAt: now,
    expiresAt: new Date(now.getTime() + LINK_TTL_MS[purpose]),
  })
  return token
}

/**
 * The person behind a link. The person stays locked until the transaction ends,
 * so two requests with the same link cannot both use it: the second one finds it
 * gone. The caller deletes it with `spendLinks` when it has been used.
 */
export async function openLink(
  tx: Tx,
  purposes: LinkPurpose[],
  token: string,
  now = new Date(),
): Promise<OpenedLink | 'unknown' | 'expired'> {
  const [link] = await tx
    .select({ userId: localLink.userId })
    .from(localLink)
    .where(eq(localLink.tokenHash, hash(token)))
  if (!link) return 'unknown'
  await holdPerson(tx, link.userId)
  const [row] = await tx
    .select({
      id: localUser.id,
      email: localUser.email,
      emailVerified: localUser.emailVerified,
      purpose: sql<LinkPurpose>`${localLink.purpose}`,
      newEmail: localLink.newEmail,
      expiresAt: localLink.expiresAt,
    })
    .from(localLink)
    .innerJoin(
      localUser,
      and(eq(localUser.id, localLink.userId), eq(localUser.email, localLink.email)),
    )
    .innerJoin(appUser, and(eq(appUser.id, localUser.id), isNull(appUser.disabledAt)))
    .where(and(eq(localLink.tokenHash, hash(token)), inArray(localLink.purpose, purposes)))
  if (!row) return 'unknown'
  const { expiresAt, ...user } = row
  return expiresAt.getTime() <= now.getTime() ? 'expired' : user
}

/** Ends the person's links: those with these purposes, or all of them. */
export async function spendLinks(
  tx: Db | Tx,
  userId: string,
  purposes?: LinkPurpose[],
): Promise<void> {
  await tx
    .delete(localLink)
    .where(and(eq(localLink.userId, userId), purposes && inArray(localLink.purpose, purposes)))
}

/**
 * The address of a link. The token is in the fragment, which a browser never
 * sends to a server, so it stays out of access logs. The page behind it acts
 * only when a person or its script asks, so a mail scanner that fetches the
 * address does not use the link up.
 */
export function linkUrl(
  appUrl: string,
  purpose: LinkPurpose,
  token: string,
  extra: { email?: string; next?: string } = {},
): string {
  const path = {
    confirm: '/verify',
    password: '/reset-password',
    'sign-in': '/sign-in-link',
    'email-from': '/change-email',
    'email-to': '/change-email',
  }
  const params = new URLSearchParams({ token })
  if (extra.email) params.set('email', extra.email)
  if (extra.next) params.set('next', extra.next)
  return `${appUrl}${path[purpose]}#${params}`
}
