import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq, gt, inArray, isNull, lte, ne } from 'drizzle-orm'
import type { Db } from '../../db'
import {
  appSession,
  appUser,
  localLink,
  localUser,
  orgMember,
  organization,
  userIdentity,
} from '../../db/schema'
import { holdPerson } from '../hold-person'
import { getOrganization } from '../local-orgs'
import type { SessionConfig } from '../session-config'
import type { OidcConfig } from './config'

// Studio-owned browser sessions (AUTH_MODE oidc or local). See
// docs/design/standalone-oidc.md, "Sessions and cookies".
//
// 🔴 THE USER IS RE-READ ON EVERY LOOKUP. A session row says "this token was
// issued to user X", never "user X may act now": a disabled user fails the very
// next request, and disabling also deletes the rows so nothing lingers.

const MAX_USER_AGENT = 512

/** Writes to lastSeenAt at most this often, so a busy page is not a write storm. */
const TOUCH_AFTER_MS = 60 * 1000

export interface SessionUser {
  userId: string
  email: string | null
  emailVerified: boolean
  name: string | null
  /** Signs in at the company: Studio has no password, and does not own the name or the address. */
  companyAccount: boolean
  activeOrganizationId: string | null
}

const hash = (token: string): string => createHash('sha256').update(token).digest('hex')

/** A new session. The token is returned once and never stored. */
export async function createSession(
  db: Db,
  cfg: Pick<OidcConfig, 'sessionMaxMs'>,
  input: { userId: string; idToken: string | null; userAgent?: string },
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  // Housekeeping with the write, as for login attempts: nothing accumulates.
  await purgeExpiredSessions(db, now)
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(now.getTime() + cfg.sessionMaxMs)
  const [person] = await db
    .select({ last: appUser.lastOrganizationId })
    .from(appUser)
    .where(eq(appUser.id, input.userId))
  const team = person?.last ? await getOrganization(db, input.userId, { id: person.last }) : null
  await db.insert(appSession).values({
    tokenHash: hash(token),
    userId: input.userId,
    activeOrganizationId: team?.id,
    idToken: input.idToken,
    userAgent: input.userAgent?.slice(0, MAX_USER_AGENT),
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
  })
  return { token, expiresAt }
}

/**
 * The signed-in user behind a cookie value, or null. Never throws for a bad
 * token. A company account whose identity provider is no longer set up is
 * signed out: turning company sign-in off must not wait for sessions to expire.
 */
export async function resolveSession(
  db: Db,
  cfg: Pick<SessionConfig, 'sessionIdleMs' | 'companyIssuer'>,
  token: string | undefined,
  now = new Date(),
): Promise<SessionUser | null> {
  if (!token || token.length > 256) return null
  const tokenHash = hash(token)
  const [row] = await db
    .select({
      userId: appSession.userId,
      activeOrganizationId: appSession.activeOrganizationId,
      lastSeenAt: appSession.lastSeenAt,
      expiresAt: appSession.expiresAt,
      email: appUser.email,
      emailVerified: appUser.emailVerified,
      name: appUser.name,
      disabledAt: appUser.disabledAt,
      ownAccount: localUser.id,
      issuer: userIdentity.issuer,
    })
    .from(appSession)
    .innerJoin(appUser, eq(appUser.id, appSession.userId))
    .leftJoin(localUser, eq(localUser.id, appUser.id))
    .leftJoin(
      userIdentity,
      and(eq(userIdentity.userId, appUser.id), eq(userIdentity.issuer, cfg.companyIssuer ?? '')),
    )
    .where(eq(appSession.tokenHash, tokenHash))
  if (!row) return null

  const expired =
    row.expiresAt.getTime() <= now.getTime() ||
    now.getTime() - row.lastSeenAt.getTime() >= cfg.sessionIdleMs
  const companyGone = row.ownAccount === null && row.issuer === null
  if (expired || row.disabledAt || companyGone) {
    await db.delete(appSession).where(eq(appSession.tokenHash, tokenHash))
    return null
  }
  if (now.getTime() - row.lastSeenAt.getTime() >= TOUCH_AFTER_MS) {
    await db.update(appSession).set({ lastSeenAt: now }).where(eq(appSession.tokenHash, tokenHash))
  }
  return {
    userId: row.userId,
    email: row.email,
    emailVerified: row.emailVerified,
    name: row.name,
    companyAccount: row.ownAccount === null,
    activeOrganizationId: row.activeOrganizationId,
  }
}

/**
 * Remembers the team last visited, so the next visit and the next sign-in open on it. A preference,
 * never a grant: access is always read from the roles. False when the person
 * cannot open that team; then nothing changes.
 */
export async function rememberOrganization(
  db: Db,
  token: string | undefined,
  userId: string,
  organizationId: string,
): Promise<boolean> {
  if (!token || token.length > 256) return false
  if (!(await getOrganization(db, userId, { id: organizationId }))) return false
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(appSession)
      .set({ activeOrganizationId: organizationId })
      .where(and(eq(appSession.tokenHash, hash(token)), eq(appSession.userId, userId)))
      .returning({ id: appSession.id })
    if (updated.length === 0) return false
    await tx
      .update(appUser)
      .set({ lastOrganizationId: organizationId })
      .where(eq(appUser.id, userId))
    return true
  })
}

/** Ends one session; returns its id_token (the logout hint) when it existed. */
export async function destroySession(db: Db, token: string | undefined): Promise<string | null> {
  if (!token || token.length > 256) return null
  const [row] = await db
    .delete(appSession)
    .where(eq(appSession.tokenHash, hash(token)))
    .returning({ idToken: appSession.idToken })
  return row?.idToken ?? null
}

export interface SessionView {
  id: string
  current: boolean
  userAgent: string | null
  createdAt: Date
  lastSeenAt: Date
}

/** The person's open sessions, newest first. Never the token, nor its hash. */
export async function listSessions(
  db: Db,
  cfg: Pick<OidcConfig, 'sessionIdleMs'>,
  userId: string,
  currentToken: string | undefined,
  now = new Date(),
): Promise<SessionView[]> {
  const rows = await db
    .select({
      id: appSession.id,
      tokenHash: appSession.tokenHash,
      userAgent: appSession.userAgent,
      createdAt: appSession.createdAt,
      lastSeenAt: appSession.lastSeenAt,
    })
    .from(appSession)
    .where(
      and(
        eq(appSession.userId, userId),
        gt(appSession.expiresAt, now),
        gt(appSession.lastSeenAt, new Date(now.getTime() - cfg.sessionIdleMs)),
      ),
    )
    .orderBy(desc(appSession.lastSeenAt))
  const current = currentToken ? hash(currentToken) : null
  return rows.map(({ tokenHash, ...row }) => ({ ...row, current: tokenHash === current }))
}

/** Ends one of the person's own sessions. False when they have no such session. */
export async function endSession(db: Db, userId: string, id: string): Promise<boolean> {
  const ended = await db
    .delete(appSession)
    .where(and(eq(appSession.id, id), eq(appSession.userId, userId)))
    .returning({ id: appSession.id })
  return ended.length > 0
}

/** Ends every session of the person but the one with this token. */
export async function endOtherSessions(
  db: Pick<Db, 'delete'>,
  userId: string,
  currentToken: string | undefined,
): Promise<void> {
  await db
    .delete(appSession)
    .where(
      and(
        eq(appSession.userId, userId),
        currentToken ? ne(appSession.tokenHash, hash(currentToken)) : undefined,
      ),
    )
}

export async function purgeExpiredSessions(db: Db, now = new Date()): Promise<void> {
  await db.delete(appSession).where(lte(appSession.expiresAt, now))
}

export class LastOwnerError extends Error {
  constructor(readonly organizationIds: string[]) {
    super('user is the only enabled owner of an organisation')
  }
}

/**
 * The organisations that would be left with no enabled owner without this
 * person. Every organisation they are in stays locked until the transaction
 * ends, so two owners cannot leave at the same time. Hold the person first
 * (hold-person.ts), so nobody can make them an owner in between.
 */
export async function organizationsOnlyOwnedBy(
  tx: Pick<Db, 'select'>,
  userId: string,
): Promise<string[]> {
  const mine = await tx
    .select({ id: organization.id })
    .from(organization)
    .innerJoin(orgMember, eq(orgMember.organizationId, organization.id))
    .where(eq(orgMember.userId, userId))
    .orderBy(organization.id)
    .for('update', { of: organization })
  if (mine.length === 0) return []
  const owners = await tx
    .select({ orgId: orgMember.organizationId, userId: orgMember.userId })
    .from(orgMember)
    .innerJoin(appUser, eq(appUser.id, orgMember.userId))
    .where(
      and(
        inArray(
          orgMember.organizationId,
          mine.map((o) => o.id),
        ),
        eq(orgMember.role, 'owner'),
        isNull(appUser.disabledAt),
      ),
    )
  return mine
    .map((o) => owners.filter((r) => r.orgId === o.id))
    .filter((of) => of.length === 1 && of[0]!.userId === userId)
    .map((of) => of[0]!.orgId)
}

/**
 * Disable a user: they are refused at login and at every request, and their
 * sessions are deleted now. Role rows are kept so re-enabling restores access.
 * Returns false for an unknown user.
 */
export async function disableUser(db: Db, userId: string, now = new Date()): Promise<boolean> {
  return db.transaction(async (tx) => {
    // The person first, then organisations: the order every change here takes.
    const enabled = await holdPerson(tx, userId)
    // An organisation must keep an enabled owner (as the member routes already
    // enforce): disabling its last one would leave nobody able to manage it.
    const blocking = enabled ? await organizationsOnlyOwnedBy(tx, userId) : []
    if (blocking.length) throw new LastOwnerError(blocking)
    const updated = await tx
      .update(appUser)
      .set({ disabledAt: now })
      .where(eq(appUser.id, userId))
      .returning({ id: appUser.id })
    if (updated.length === 0) return false
    await tx.delete(appSession).where(eq(appSession.userId, userId))
    // A link sent before this must not work again when the person is enabled.
    await tx.delete(localLink).where(eq(localLink.userId, userId))
    return true
  })
}

export async function enableUser(db: Db, userId: string): Promise<boolean> {
  const updated = await db
    .update(appUser)
    .set({ disabledAt: null })
    .where(eq(appUser.id, userId))
    .returning({ id: appUser.id })
  return updated.length > 0
}
