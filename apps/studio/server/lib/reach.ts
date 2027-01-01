import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Db } from '../db'
import {
  auditLog,
  client,
  clientMember,
  orgInvitation,
  orgMember,
  organization,
  project,
  projectInvitation,
  projectMember,
} from '../db/schema'
import type { Role } from '../../utils/roles'
import { auditRow, type AuditEventInput } from './audit'
import { ownsIdentity } from './oidc/config'
import { authorizerKind } from './runtime-flags'

// What people can reach in a team besides, or instead of, a role in it: single clients
// and single brands. Who may do what with it is decided in local-authorizer.ts.

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Reader = Pick<Db, 'select'>

export interface Reach {
  id: string
  name: string
  role: Role
}

/**
 * Choosing clients or brands for a person needs Studio's own tables for both people and
 * permissions. The separate services know nothing of clients, and would refuse in silence.
 */
export function canGiveReach(env: Record<string, string | undefined> = process.env): boolean {
  return ownsIdentity(env) && authorizerKind(env.AUTHORIZER) === 'local'
}

/** Access to single clients in a team, of everyone or of one person. */
export function clientReach(db: Reader, orgId: string, userId?: string) {
  return db
    .select({
      userId: clientMember.userId,
      id: client.id,
      name: client.name,
      role: sql<Role>`${clientMember.role}`,
      memberName: clientMember.memberName,
      memberEmail: clientMember.memberEmail,
      createdAt: clientMember.createdAt,
    })
    .from(clientMember)
    .innerJoin(client, eq(client.id, clientMember.clientId))
    .where(
      and(
        eq(client.organizationId, orgId),
        userId === undefined ? undefined : eq(clientMember.userId, userId),
      ),
    )
    .orderBy(sql`lower(${client.name})`)
}

/** Access to single brands in a team, of everyone or of one person. */
export function brandReach(db: Reader, orgId: string, userId?: string) {
  return db
    .select({
      userId: projectMember.userId,
      id: project.id,
      name: project.name,
      role: sql<Role>`${projectMember.role}`,
      memberName: projectMember.memberName,
      memberEmail: projectMember.memberEmail,
      createdAt: projectMember.createdAt,
    })
    .from(projectMember)
    .innerJoin(project, eq(project.id, projectMember.projectId))
    .where(
      and(
        eq(project.organizationId, orgId),
        userId === undefined ? undefined : eq(projectMember.userId, userId),
      ),
    )
    .orderBy(sql`lower(${project.name})`)
}

/** Holds off every other change of who can reach what in the team. */
export async function lockTeam(tx: Tx, orgId: string): Promise<void> {
  await tx
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.id, orgId))
    .for('update')
}

/** Only people the team already has can be given more: a new one is invited. */
export async function isInTeam(db: Reader, orgId: string, userId: string): Promise<boolean> {
  const [member, clients, brands] = await Promise.all([
    db
      .select({ userId: orgMember.userId })
      .from(orgMember)
      .where(and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, userId))),
    clientReach(db, orgId, userId),
    brandReach(db, orgId, userId),
  ])
  return member.length + clients.length + brands.length > 0
}

export interface EndedReach {
  clients: Reach[]
  brands: Reach[]
}

/**
 * Takes away every client and brand a person was given in a team, with one line in the
 * activity for each. Part of removing them, or of their leaving.
 */
export async function endReach(
  tx: Tx,
  orgId: string,
  userId: string,
  actor: Pick<AuditEventInput, 'actorUserId' | 'actorEmail'>,
): Promise<EndedReach> {
  const [clients, brands] = [
    await clientReach(tx, orgId, userId),
    await brandReach(tx, orgId, userId),
  ]
  for (const c of clients) {
    await tx
      .delete(clientMember)
      .where(and(eq(clientMember.clientId, c.id), eq(clientMember.userId, userId)))
    await tx.insert(auditLog).values(
      auditRow(null, {
        ...actor,
        organizationId: orgId,
        action: 'client.access_changed',
        targetType: 'client',
        targetId: c.id,
        targetLabel: c.name,
        before: { role: c.role, memberUserId: userId, memberEmail: c.memberEmail },
      }),
    )
  }
  for (const b of brands) {
    await tx
      .delete(projectMember)
      .where(and(eq(projectMember.projectId, b.id), eq(projectMember.userId, userId)))
    await tx.insert(auditLog).values(
      auditRow(null, {
        ...actor,
        organizationId: orgId,
        action: 'project.member.removed',
        targetType: 'project',
        targetId: b.id,
        targetLabel: b.name,
        before: { role: b.role, memberUserId: userId, memberEmail: b.memberEmail },
      }),
    )
  }
  return { clients, brands }
}

/** Ends every waiting invitation in the team to an address. */
export async function endInvitations(tx: Tx, orgId: string, email: string): Promise<void> {
  const address = email.toLowerCase()
  await tx
    .update(orgInvitation)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(orgInvitation.organizationId, orgId),
        eq(orgInvitation.email, address),
        isNull(orgInvitation.acceptedAt),
        isNull(orgInvitation.revokedAt),
      ),
    )
  await tx
    .update(projectInvitation)
    .set({ status: 'cancelled' })
    .where(
      and(
        eq(sql`lower(${projectInvitation.email})`, address),
        eq(projectInvitation.status, 'pending'),
        sql`${projectInvitation.projectId} in (select ${project.id} from ${project} where ${project.organizationId} = ${orgId})`,
      ),
    )
}
