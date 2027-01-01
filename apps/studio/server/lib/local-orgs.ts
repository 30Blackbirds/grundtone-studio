import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import type { Db } from '../db'
import {
  apiKey,
  appUser,
  auditLog,
  client,
  clientMember,
  orgInvitation,
  orgMember,
  orgMemberClaim,
  organization,
  project,
  projectMember,
} from '../db/schema'
import { holdPerson } from './hold-person'
import { auditRow, type AuditEventInput } from './audit'
import { brandReach, clientReach, endInvitations, endReach, isInTeam } from './reach'
import { mayManagePeople } from './org-membership-input'
import { atLeast, isRole, type Role } from '../../utils/roles'

// Studio-owned organisations, members and invitations (AUTH_MODE=oidc). The
// better-auth mode keeps these in the auth service (org-membership.ts); nothing
// here is called there. See docs/design/standalone-oidc.md.
//
// 🔴 THE RULES LIVE HERE, NOT IN THE ROUTES. Every function takes the ACTOR and
// the organisation id and decides from org_member INSIDE its own transaction:
//
//   - an actor who is not a member of the organisation gets `not_found`, the same
//     answer as for an organisation that does not exist, so ids of other tenants
//     cannot be probed;
//   - every row touched is selected by (organization id AND its own id), so an id
//     from another organisation can never be reached through this one;
//   - the organisation row is locked FOR UPDATE for any change of who holds a
//     role, so two concurrent changes cannot both pass the last-owner check.
//
// Last-owner protection: a change that would leave an organisation with no
// ENABLED owner is refused (`last_owner`). A disabled user does not count.

export type LocalOrgErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'slug_taken'
  | 'last_owner'
  | 'invalid_input'
  | 'org_not_empty'
  | 'invitation_invalid'
  | 'email_unverified'
  | 'too_many_invitations'
  | 'already_joined'
  | 'no_reach'

export class LocalOrgError extends Error {
  constructor(
    readonly code: LocalOrgErrorCode,
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'LocalOrgError'
  }
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export interface Actor {
  id: string
  email?: string | null
}

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const MAX_PENDING_INVITATIONS = 200

const SLUG = /^[a-z0-9-]{1,100}$/
const hash = (token: string): string => createHash('sha256').update(token).digest('hex')

const audit = (actor: Actor, input: AuditEventInput) =>
  auditRow(null, {
    ...input,
    actorUserId: actor.id,
    ...(actor.email ? { actorEmail: actor.email } : {}),
  })

/** The actor's role in the org, or not_found (never "exists but not yours"). */
async function roleIn(tx: Tx, orgId: string, userId: string): Promise<Role> {
  const [row] = await tx
    .select({ role: orgMember.role })
    .from(orgMember)
    .where(and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, userId)))
  if (!row || !isRole(row.role)) throw new LocalOrgError('not_found')
  return row.role
}

/** Locks the organisation row; not_found when it does not exist. */
async function lockOrg(tx: Tx, orgId: string) {
  const [org] = await tx.select().from(organization).where(eq(organization.id, orgId)).for('update')
  if (!org) throw new LocalOrgError('not_found')
  return org
}

/**
 * Any change to a member made in Studio makes that row Studio's: the IdP role
 * claim (oidc/claim-roles.ts) stops managing it.
 */
async function unmarkClaim(tx: Tx, orgId: string, userId: string) {
  await tx
    .delete(orgMemberClaim)
    .where(and(eq(orgMemberClaim.organizationId, orgId), eq(orgMemberClaim.userId, userId)))
}

/** Enabled owners of the org, optionally leaving one user out. */
async function enabledOwners(tx: Tx, orgId: string, except?: string): Promise<number> {
  const rows = await tx
    .select({ userId: orgMember.userId, disabledAt: appUser.disabledAt })
    .from(orgMember)
    .innerJoin(appUser, eq(appUser.id, orgMember.userId))
    .where(and(eq(orgMember.organizationId, orgId), eq(orgMember.role, 'owner')))
  return rows.filter((r) => r.userId !== except && !r.disabledAt).length
}

async function assertOwnerRemains(tx: Tx, orgId: string, leaving: string, was: Role) {
  if (was === 'owner' && (await enabledOwners(tx, orgId, leaving)) === 0) {
    throw new LocalOrgError('last_owner')
  }
}

// ─── organisations ───────────────────────────────────────────────────────────

export interface OrgView {
  id: string
  name: string
  slug: string
  createdAt: Date
}

export async function createOrganization(
  db: Db,
  actor: Actor,
  input: { name: string; slug: string },
): Promise<OrgView> {
  const name = input.name.trim()
  if (!name || name.length > 200 || !SLUG.test(input.slug)) throw new LocalOrgError('invalid_input')
  return db.transaction(async (tx) => {
    if (!(await holdPerson(tx, actor.id))) throw new LocalOrgError('forbidden')
    const id = randomUUID()
    const [org] = await tx
      .insert(organization)
      .values({ id, name, slug: input.slug })
      .onConflictDoNothing()
      .returning()
    if (!org) throw new LocalOrgError('slug_taken')
    await tx.insert(orgMember).values({ organizationId: id, userId: actor.id, role: 'owner' })
    await tx.insert(auditLog).values(
      audit(actor, {
        organizationId: id,
        action: 'organization.created',
        targetType: 'organization',
        targetId: id,
        targetLabel: name,
      }),
    )
    return org
  })
}

/**
 * What a person may open: teams they have a role in, and teams where they have a client or
 * a brand. In the second kind `role` is null.
 */
const openTo = (userId: string) =>
  or(
    isNotNull(orgMember.role),
    sql`exists (select 1 from ${clientMember} join ${client} on ${client.id} = ${clientMember.clientId}
      where ${client.organizationId} = ${organization.id} and ${clientMember.userId} = ${userId})`,
    sql`exists (select 1 from ${projectMember} join ${project} on ${project.id} = ${projectMember.projectId}
      where ${project.organizationId} = ${organization.id} and ${projectMember.userId} = ${userId})`,
  )

/** An org by id or slug, only if `userId` may open it. */
export async function getOrganization(
  db: Db,
  userId: string,
  by: { id: string } | { slug: string },
): Promise<(OrgView & { role: Role | null }) | null> {
  const where = 'id' in by ? eq(organization.id, by.id) : eq(organization.slug, by.slug)
  const [row] = await db
    .select({ org: organization, role: orgMember.role })
    .from(organization)
    .leftJoin(
      orgMember,
      and(eq(orgMember.organizationId, organization.id), eq(orgMember.userId, userId)),
    )
    .where(and(where, openTo(userId)))
  return row ? { ...row.org, role: isRole(row.role) ? row.role : null } : null
}

/** Every org the person may open, with their role in it. */
export async function listOrganizations(
  db: Db,
  userId: string,
): Promise<Array<OrgView & { role: Role | null }>> {
  const rows = await db
    .select({ org: organization, role: orgMember.role })
    .from(organization)
    .leftJoin(
      orgMember,
      and(eq(orgMember.organizationId, organization.id), eq(orgMember.userId, userId)),
    )
    .where(openTo(userId))
    .orderBy(organization.createdAt)
  return rows.map(({ org, role }) => ({ ...org, role: isRole(role) ? role : null }))
}

/** A new name; the address stays. Owner only. */
export async function renameOrganization(
  db: Db,
  actor: Actor,
  orgId: string,
  name: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const org = await lockOrg(tx, orgId)
    if ((await roleIn(tx, orgId, actor.id)) !== 'owner') throw new LocalOrgError('forbidden')
    if (org.name === name) return
    await tx.update(organization).set({ name }).where(eq(organization.id, orgId))
    await tx.insert(auditLog).values(
      audit(actor, {
        organizationId: orgId,
        action: 'organization.updated',
        targetType: 'organization',
        targetId: orgId,
        targetLabel: name,
        before: { name: org.name },
        after: { name },
      }),
    )
  })
}

/** Delete an org. Owner only; refused while it still has projects. */
export async function deleteOrganization(db: Db, actor: Actor, orgId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const org = await lockOrg(tx, orgId)
    const role = await roleIn(tx, orgId, actor.id)
    if (role !== 'owner') throw new LocalOrgError('forbidden')
    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(project)
      .where(eq(project.organizationId, orgId))
    if (n > 0) throw new LocalOrgError('org_not_empty')
    // Nobody holds a role here afterwards, so nobody could revoke them later.
    await tx
      .update(apiKey)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKey.organizationId, orgId), isNull(apiKey.revokedAt)))
    await tx.delete(client).where(eq(client.organizationId, orgId))
    await tx.delete(orgMember).where(eq(orgMember.organizationId, orgId))
    await tx.delete(organization).where(eq(organization.id, orgId))
    await tx.insert(auditLog).values(
      audit(actor, {
        organizationId: orgId,
        action: 'organization.deleted',
        targetType: 'organization',
        targetId: orgId,
        targetLabel: org.name,
      }),
    )
  })
}

// ─── members ─────────────────────────────────────────────────────────────────

export interface MemberView {
  userId: string
  role: Role
  email: string | null
  name: string | null
  disabled: boolean
  joinedAt: Date
  /** The role comes from company sign-in, which may change it at the next one. */
  fromCompany: boolean
}

/** Members of an org, to any member of it. */
export async function listMembers(db: Db, actor: Actor, orgId: string): Promise<MemberView[]> {
  return db.transaction(async (tx) => {
    await roleIn(tx, orgId, actor.id)
    const rows = await tx
      .select({
        userId: orgMember.userId,
        role: orgMember.role,
        email: appUser.email,
        name: appUser.name,
        disabledAt: appUser.disabledAt,
        joinedAt: orgMember.createdAt,
        claim: orgMemberClaim.userId,
      })
      .from(orgMember)
      .leftJoin(appUser, eq(appUser.id, orgMember.userId))
      .leftJoin(
        orgMemberClaim,
        and(
          eq(orgMemberClaim.organizationId, orgMember.organizationId),
          eq(orgMemberClaim.userId, orgMember.userId),
        ),
      )
      .where(eq(orgMember.organizationId, orgId))
    return rows
      .filter((r): r is typeof r & { role: Role } => isRole(r.role))
      .map((r) => ({
        userId: r.userId,
        role: r.role,
        email: r.email,
        name: r.name,
        disabled: r.disabledAt !== null,
        joinedAt: r.joinedAt,
        fromCompany: r.claim !== null,
      }))
  })
}

/** The role in the team, or null for someone with only clients or brands; not_found for a stranger. */
async function teamRoleOf(tx: Tx, orgId: string, userId: string): Promise<Role | null> {
  const [row] = await tx
    .select({ role: orgMember.role })
    .from(orgMember)
    .where(and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, userId)))
  if (row && isRole(row.role)) return row.role
  if (!(await isInTeam(tx, orgId, userId))) throw new LocalOrgError('not_found')
  return null
}

/**
 * Gives a person another role in the team. Null takes the whole team away and leaves the
 * clients and brands they were given; someone without any is removed instead.
 */
export async function changeMemberRole(
  db: Db,
  actor: Actor,
  orgId: string,
  targetUserId: string,
  role: Role | null,
): Promise<void> {
  if (role !== null && !isRole(role)) throw new LocalOrgError('invalid_input')
  await db.transaction(async (tx) => {
    // First of all locks: it may be a person who is being deleted.
    const active = await holdPerson(tx, targetUserId)
    await lockOrg(tx, orgId)
    if (!mayManagePeople(await roleIn(tx, orgId, actor.id))) throw new LocalOrgError('forbidden')
    const current = await teamRoleOf(tx, orgId, targetUserId)
    if (current === role) return
    if (current && role !== 'owner') await assertOwnerRemains(tx, orgId, targetUserId, current)
    const row = and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, targetUserId))
    if (role === null) {
      const [clients, brands] = [
        await clientReach(tx, orgId, targetUserId),
        await brandReach(tx, orgId, targetUserId),
      ]
      if (clients.length + brands.length === 0) throw new LocalOrgError('no_reach')
      await tx.delete(orgMember).where(row)
    } else if (current) {
      await tx.update(orgMember).set({ role }).where(row)
    } else {
      if (!active) throw new LocalOrgError('not_found')
      await tx.insert(orgMember).values({ organizationId: orgId, userId: targetUserId, role })
    }
    await unmarkClaim(tx, orgId, targetUserId)
    await tx.insert(auditLog).values(
      audit(actor, {
        organizationId: orgId,
        action: 'member.role_changed',
        targetType: 'member',
        targetId: targetUserId,
        before: { role: current },
        after: { role },
      }),
    )
  })
}

/**
 * Ends everything a person has in the team: the role, single clients and brands, and
 * waiting invitations to their address. What they made stays.
 */
async function endMembership(
  tx: Tx,
  actor: Actor,
  orgId: string,
  userId: string,
  action: 'member.removed' | 'member.left',
): Promise<void> {
  const role = await teamRoleOf(tx, orgId, userId)
  if (role) await assertOwnerRemains(tx, orgId, userId, role)
  await tx
    .delete(orgMember)
    .where(and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, userId)))
  await unmarkClaim(tx, orgId, userId)
  const [person] = await tx
    .select({ email: appUser.email })
    .from(appUser)
    .where(eq(appUser.id, userId))
  // First: an invitation being accepted right now is waited for, and then ended below.
  if (person?.email) await endInvitations(tx, orgId, person.email)
  await endReach(tx, orgId, userId, { actorUserId: actor.id, actorEmail: actor.email ?? undefined })
  await tx.insert(auditLog).values(
    audit(actor, {
      organizationId: orgId,
      action,
      targetType: 'member',
      targetId: userId,
      before: { role },
    }),
  )
}

export async function removeMember(
  db: Db,
  actor: Actor,
  orgId: string,
  targetUserId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockOrg(tx, orgId)
    if (!mayManagePeople(await roleIn(tx, orgId, actor.id))) throw new LocalOrgError('forbidden')
    await endMembership(tx, actor, orgId, targetUserId, 'member.removed')
  })
}

/**
 * Hand ownership to another member in one step: the target becomes owner and
 * the caller steps down to `stepDownTo`. Only an owner may do this; the target
 * must be an enabled member other than the caller. The organisation keeps an
 * enabled owner throughout, so there is no moment without one.
 */
export async function transferOwnership(
  db: Db,
  actor: Actor,
  orgId: string,
  targetUserId: string,
  stepDownTo: Role = 'editor',
): Promise<void> {
  if (!isRole(stepDownTo) || stepDownTo === 'owner' || targetUserId === actor.id) {
    throw new LocalOrgError('invalid_input')
  }
  await db.transaction(async (tx) => {
    await lockOrg(tx, orgId)
    if ((await roleIn(tx, orgId, actor.id)) !== 'owner') throw new LocalOrgError('forbidden')
    const [target] = await tx
      .select({ role: orgMember.role, disabledAt: appUser.disabledAt })
      .from(orgMember)
      .leftJoin(appUser, eq(appUser.id, orgMember.userId))
      .where(and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, targetUserId)))
    if (!target || !isRole(target.role)) throw new LocalOrgError('not_found')
    // A disabled user cannot sign in, so handing them the organisation would
    // leave it with no owner who can act.
    if (target.disabledAt) throw new LocalOrgError('invalid_input')
    const changes: Array<[string, Role, Role]> = [
      [targetUserId, target.role, 'owner'],
      [actor.id, 'owner', stepDownTo],
    ]
    for (const [userId, before, after] of changes) {
      if (before === after) continue
      await tx
        .update(orgMember)
        .set({ role: after })
        .where(and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, userId)))
      await tx.insert(auditLog).values(
        audit(actor, {
          organizationId: orgId,
          action: 'member.role_changed',
          targetType: 'member',
          targetId: userId,
          before: { role: before },
          after: { role: after },
        }),
      )
    }
  })
}

/** Anyone may leave, unless they are the last enabled owner. */
export async function leaveOrganization(db: Db, actor: Actor, orgId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await lockOrg(tx, orgId)
    await endMembership(tx, actor, orgId, actor.id, 'member.left')
  })
}

// ─── invitations ─────────────────────────────────────────────────────────────

export interface InvitationView {
  id: string
  email: string
  role: Role
  createdAt: Date
  expiresAt: Date
  expired: boolean
  clientIds: string[] | null
  projectIds: string[] | null
  /** Names of the chosen clients or brands. Both empty: the whole team. */
  clients: string[]
  brands: string[]
}

export interface InvitationInput {
  email: string
  role: Role
  clientIds?: string[]
  projectIds?: string[]
}

const normEmail = (e: string) => e.trim().toLowerCase()
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Invite an e-mail address. Returns the plaintext token ONCE (for the link);
 * only its hash is stored. A new invitation replaces any pending one for the
 * same address in the same organisation.
 */
export async function createInvitation(
  db: Db,
  actor: Actor,
  orgId: string,
  input: InvitationInput,
  now = new Date(),
): Promise<{ id: string; token: string; expiresAt: Date }> {
  const email = normEmail(input.email)
  if (!EMAIL.test(email) || email.length > 320 || !isRole(input.role)) {
    throw new LocalOrgError('invalid_input')
  }
  const clientIds = input.clientIds && [...new Set(input.clientIds)]
  const projectIds = input.projectIds && [...new Set(input.projectIds)]
  // An empty choice is a mistake, and must not become the whole team.
  if ((clientIds && projectIds) || clientIds?.length === 0 || projectIds?.length === 0) {
    throw new LocalOrgError('invalid_input')
  }
  // A client has no owner: that is the team.
  if (clientIds && input.role === 'owner') throw new LocalOrgError('invalid_input')
  return db.transaction(async (tx) => {
    await lockOrg(tx, orgId)
    if (!mayManagePeople(await roleIn(tx, orgId, actor.id))) throw new LocalOrgError('forbidden')
    const chosen = {
      clients: clientIds ? await clientsIn(tx, orgId, clientIds) : [],
      brands: projectIds ? await brandsIn(tx, orgId, projectIds) : [],
    }
    if (chosen.clients.length !== (clientIds?.length ?? 0)) throw new LocalOrgError('not_found')
    if (chosen.brands.length !== (projectIds?.length ?? 0)) throw new LocalOrgError('not_found')
    await tx
      .update(orgInvitation)
      .set({ revokedAt: now })
      .where(
        and(
          eq(orgInvitation.organizationId, orgId),
          eq(orgInvitation.email, email),
          isNull(orgInvitation.acceptedAt),
          isNull(orgInvitation.revokedAt),
        ),
      )
    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(orgInvitation)
      .where(pending(orgId, now))
    if (n >= MAX_PENDING_INVITATIONS) throw new LocalOrgError('too_many_invitations')
    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS)
    const [row] = await tx
      .insert(orgInvitation)
      .values({
        organizationId: orgId,
        email,
        role: input.role,
        clientIds,
        projectIds,
        tokenHash: hash(token),
        invitedBy: actor.id,
        createdAt: now,
        expiresAt,
      })
      .returning({ id: orgInvitation.id })
    await tx.insert(auditLog).values(
      audit(actor, {
        organizationId: orgId,
        action: 'member.invited',
        targetType: 'invitation',
        targetId: row!.id,
        targetLabel: email,
        after: {
          role: input.role,
          ...(clientIds && { clients: chosen.clients.map((c) => c.name) }),
          ...(projectIds && { brands: chosen.brands.map((b) => b.name) }),
        },
      }),
    )
    return { id: row!.id, token, expiresAt }
  })
}

const clientsIn = (tx: Pick<Db, 'select'>, orgId: string, ids: string[]) =>
  tx
    .select({ id: client.id, name: client.name })
    .from(client)
    .where(and(eq(client.organizationId, orgId), inArray(client.id, ids)))

const brandsIn = (tx: Pick<Db, 'select'>, orgId: string, ids: string[]) =>
  tx
    .select({ id: project.id, name: project.name })
    .from(project)
    .where(and(eq(project.organizationId, orgId), inArray(project.id, ids)))

/** Not accepted, withdrawn or expired. */
export const isPending = (now: Date) =>
  and(
    isNull(orgInvitation.acceptedAt),
    isNull(orgInvitation.revokedAt),
    gt(orgInvitation.expiresAt, now),
  )

const pending = (orgId: string, now: Date) =>
  and(eq(orgInvitation.organizationId, orgId), isPending(now))

/** Whom an open invitation is for. Reading it does not use it up. */
export async function findPendingInvitation(
  db: Db | Tx,
  token: string,
  now = new Date(),
): Promise<{ email: string } | null> {
  const [row] = await db
    .select({ email: orgInvitation.email })
    .from(orgInvitation)
    .where(and(eq(orgInvitation.tokenHash, hash(token)), isPending(now)))
  return row ?? null
}

/** Gives an invitation a new token and a new week, and returns the token once. */
export async function renewInvitation(tx: Tx, id: string, now = new Date()): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  await tx
    .update(orgInvitation)
    .set({ tokenHash: hash(token), expiresAt: new Date(now.getTime() + INVITATION_TTL_MS) })
    .where(eq(orgInvitation.id, id))
  return token
}

export async function listInvitations(
  db: Db,
  actor: Actor,
  orgId: string,
  now = new Date(),
): Promise<InvitationView[]> {
  return db.transaction(async (tx) => {
    if (!mayManagePeople(await roleIn(tx, orgId, actor.id))) throw new LocalOrgError('forbidden')
    // Those that ran out are shown too, so they can be sent again.
    const rows = await tx
      .select()
      .from(orgInvitation)
      .where(
        and(
          eq(orgInvitation.organizationId, orgId),
          isNull(orgInvitation.acceptedAt),
          isNull(orgInvitation.revokedAt),
        ),
      )
      .orderBy(desc(orgInvitation.createdAt))
    const clients = new Map(
      (
        await clientsIn(
          tx,
          orgId,
          rows.flatMap((r) => r.clientIds ?? []),
        )
      ).map((c) => [c.id, c.name]),
    )
    const brands = new Map(
      (
        await brandsIn(
          tx,
          orgId,
          rows.flatMap((r) => r.projectIds ?? []),
        )
      ).map((b) => [b.id, b.name]),
    )
    return rows
      .filter((r): r is typeof r & { role: Role } => isRole(r.role))
      .map((r) => ({
        id: r.id,
        email: r.email,
        role: r.role,
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
        expired: r.expiresAt <= now,
        clientIds: r.clientIds,
        projectIds: r.projectIds,
        // One that is deleted since is left out.
        clients: (r.clientIds ?? []).flatMap((id) => clients.get(id) ?? []),
        brands: (r.projectIds ?? []).flatMap((id) => brands.get(id) ?? []),
      }))
  })
}

export async function revokeInvitation(
  db: Db,
  actor: Actor,
  orgId: string,
  invitationId: string,
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    if (!mayManagePeople(await roleIn(tx, orgId, actor.id))) throw new LocalOrgError('forbidden')
    // Selected by org AND id: an invitation of another organisation is not found.
    const [inv] = await tx
      .select()
      .from(orgInvitation)
      .where(and(eq(orgInvitation.organizationId, orgId), eq(orgInvitation.id, invitationId)))
    if (!inv) throw new LocalOrgError('not_found')
    if (inv.acceptedAt) throw new LocalOrgError('already_joined')
    const done = await tx
      .update(orgInvitation)
      .set({ revokedAt: now })
      .where(
        and(
          eq(orgInvitation.id, inv.id),
          isNull(orgInvitation.acceptedAt),
          isNull(orgInvitation.revokedAt),
        ),
      )
      .returning({ id: orgInvitation.id })
    if (done.length === 0) {
      const [late] = await tx
        .select({ acceptedAt: orgInvitation.acceptedAt })
        .from(orgInvitation)
        .where(eq(orgInvitation.id, inv.id))
      throw new LocalOrgError(late?.acceptedAt ? 'already_joined' : 'not_found')
    }
    await tx.insert(auditLog).values(
      audit(actor, {
        organizationId: orgId,
        action: 'member.invite_cancelled',
        targetType: 'invitation',
        targetId: inv.id,
        targetLabel: inv.email,
      }),
    )
  })
}

type Invitee = { id: string; email: string | null; emailVerified: boolean }

/** The open invitation a link is for, when it was sent to this person. */
async function invitationFor(
  tx: Tx,
  user: Invitee,
  token: string,
  opts: { requireEmailVerified: boolean },
  now: Date,
) {
  const [inv] = await tx
    .select()
    .from(orgInvitation)
    .where(eq(orgInvitation.tokenHash, hash(token)))
  const { role } = inv ?? {}
  if (
    !inv ||
    inv.acceptedAt ||
    inv.revokedAt ||
    inv.expiresAt.getTime() <= now.getTime() ||
    !isRole(role) ||
    !user.email ||
    normEmail(user.email) !== inv.email
  ) {
    throw new LocalOrgError('invitation_invalid')
  }
  if (opts.requireEmailVerified && !user.emailVerified) throw new LocalOrgError('email_unverified')
  return { ...inv, role }
}

async function giveTeamRole(tx: Tx, orgId: string, userId: string, role: Role): Promise<Role> {
  const row = and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, userId))
  const [existing] = await tx.select({ role: orgMember.role }).from(orgMember).where(row)
  if (!existing) {
    await tx.insert(orgMember).values({ organizationId: orgId, userId, role })
    return role
  }
  if (isRole(existing.role) && atLeast(existing.role, role)) return existing.role
  await tx.update(orgMember).set({ role }).where(row)
  return role
}

/** The clients or brands of an invitation that still exist. Nobody gets a lower role than before. */
async function giveReach(
  tx: Tx,
  user: Invitee,
  inv: typeof orgInvitation.$inferSelect & { role: Role },
): Promise<Role> {
  const { role, organizationId, invitedBy } = inv
  const [person] = await tx
    .select({ name: appUser.name })
    .from(appUser)
    .where(eq(appUser.id, user.id))
  const who = {
    userId: user.id,
    memberEmail: user.email,
    memberName: person?.name ?? null,
    role,
    invitedBy,
  }
  const clients = inv.clientIds ? await clientsIn(tx, organizationId, inv.clientIds) : []
  const brands = inv.projectIds ? await brandsIn(tx, organizationId, inv.projectIds) : []
  if (clients.length + brands.length === 0) throw new LocalOrgError('invitation_invalid')
  for (const { id } of clients) {
    await tx
      .insert(clientMember)
      .values({ ...who, clientId: id })
      .onConflictDoUpdate({
        target: [clientMember.clientId, clientMember.userId],
        set: { role },
        setWhere: eq(clientMember.role, 'viewer'),
      })
  }
  for (const { id } of brands) {
    await tx
      .insert(projectMember)
      .values({ ...who, projectId: id })
      .onConflictDoUpdate({
        target: [projectMember.projectId, projectMember.userId],
        set: { role },
        setWhere: role === 'owner' ? undefined : eq(projectMember.role, 'viewer'),
      })
  }
  return role
}

export interface InvitationPreview {
  organizationName: string
  organizationSlug: string
  role: Role
  /** Null when the person who invited is gone, or has no name but an address. */
  invitedBy: string | null
  clients: string[]
  brands: string[]
}

/**
 * What an open invitation is for, to whoever holds its link. Never the invited address:
 * the link may have been passed on. Null for one that is used, old, withdrawn or unknown.
 */
export async function previewInvitation(
  db: Db,
  token: string,
  now = new Date(),
): Promise<InvitationPreview | null> {
  if (!token || token.length > 200) return null
  const [row] = await db
    .select({ inv: orgInvitation, org: organization, inviter: appUser.name })
    .from(orgInvitation)
    .innerJoin(organization, eq(organization.id, orgInvitation.organizationId))
    .leftJoin(appUser, eq(appUser.id, orgInvitation.invitedBy))
    .where(
      and(
        eq(orgInvitation.tokenHash, hash(token)),
        isNull(orgInvitation.acceptedAt),
        isNull(orgInvitation.revokedAt),
        gt(orgInvitation.expiresAt, now),
      ),
    )
  const role = row?.inv.role
  if (!row || !isRole(role)) return null
  const { inv, org, inviter } = row
  const clients = inv.clientIds ? await clientsIn(db, org.id, inv.clientIds) : []
  const brands = inv.projectIds ? await brandsIn(db, org.id, inv.projectIds) : []
  if ((inv.clientIds || inv.projectIds) && clients.length + brands.length === 0) return null
  return {
    organizationName: org.name,
    organizationSlug: org.slug,
    role,
    invitedBy: inviter && !inviter.includes('@') ? inviter : null,
    clients: clients.map((c) => c.name),
    brands: brands.map((b) => b.name),
  }
}

/**
 * Says no to an invitation for good. The owner no longer sees it as waiting, finds it in
 * the activity, and may invite again.
 */
export async function declineInvitation(
  db: Db,
  user: Invitee,
  token: string,
  opts: { requireEmailVerified: boolean },
  now = new Date(),
): Promise<void> {
  if (!token || token.length > 200) throw new LocalOrgError('invitation_invalid')
  await db.transaction(async (tx) => {
    const inv = await invitationFor(tx, user, token, opts, now)
    const ended = await tx
      .update(orgInvitation)
      .set({ revokedAt: now })
      .where(
        and(
          eq(orgInvitation.id, inv.id),
          isNull(orgInvitation.acceptedAt),
          isNull(orgInvitation.revokedAt),
        ),
      )
      .returning({ id: orgInvitation.id })
    if (ended.length === 0) throw new LocalOrgError('invitation_invalid')
    await tx.insert(auditLog).values(
      audit(user, {
        organizationId: inv.organizationId,
        action: 'member.invite_declined',
        targetType: 'invitation',
        targetId: inv.id,
        targetLabel: inv.email,
      }),
    )
  })
}

/**
 * Accept an invitation by its token. The signed-in user's e-mail must match the
 * invited one, and, when `requireEmailVerified`, the IdP must vouch for it.
 * Every other failure is the same `invitation_invalid`, so a wrong, used,
 * revoked, expired or someone else's token cannot be told apart.
 *
 * The role is the invitation's, never one from the request. An existing member
 * is never lowered by accepting.
 */
export async function acceptInvitation(
  db: Db,
  user: Invitee,
  token: string,
  opts: { requireEmailVerified: boolean },
  now = new Date(),
): Promise<{ organizationId: string; role: Role }> {
  if (!token || token.length > 200) throw new LocalOrgError('invitation_invalid')
  return db.transaction(async (tx) => {
    if (!(await holdPerson(tx, user.id))) throw new LocalOrgError('invitation_invalid')
    const inv = await invitationFor(tx, user, token, opts, now)

    await lockOrg(tx, inv.organizationId).catch(() => {
      throw new LocalOrgError('invitation_invalid')
    })
    // Consumed in one statement: two concurrent accepts cannot both win.
    const used = await tx
      .update(orgInvitation)
      .set({ acceptedAt: now })
      .where(
        and(
          eq(orgInvitation.id, inv.id),
          isNull(orgInvitation.acceptedAt),
          isNull(orgInvitation.revokedAt),
        ),
      )
      .returning({ id: orgInvitation.id })
    if (used.length === 0) throw new LocalOrgError('invitation_invalid')

    const role =
      inv.clientIds || inv.projectIds
        ? await giveReach(tx, user, inv)
        : await giveTeamRole(tx, inv.organizationId, user.id, inv.role)
    // An accepted invitation is Studio's decision, even when it kept a higher role.
    if (!inv.clientIds && !inv.projectIds) await unmarkClaim(tx, inv.organizationId, user.id)
    await tx.insert(auditLog).values(
      audit(
        { id: user.id, email: user.email },
        {
          organizationId: inv.organizationId,
          action: 'member.invite_accepted',
          targetType: 'invitation',
          targetId: inv.id,
          after: { role },
        },
      ),
    )
    return { organizationId: inv.organizationId, role }
  })
}
