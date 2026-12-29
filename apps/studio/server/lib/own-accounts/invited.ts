import { and, desc, eq, gt, sql } from 'drizzle-orm'
import type { Db } from '../../db'
import { orgInvitation, project, projectInvitation } from '../../db/schema'
import { findPendingInvitation, isPending, renewInvitation } from '../local-orgs'
import type { Tx } from './links'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The address that the invitation at this page was sent to, or null when it is not open. */
export async function invitedAddress(
  db: Db | Tx,
  path: string | undefined,
  now = new Date(),
): Promise<string | null> {
  const [, inProject, ref] = /^\/invitations\/(project\/)?([\w-]{1,200})$/.exec(path ?? '') ?? []
  if (!ref) return null
  if (!inProject) return (await findPendingInvitation(db, ref, now))?.email ?? null
  if (!UUID.test(ref)) return null
  const [row] = await db
    .select({ email: projectInvitation.email })
    .from(projectInvitation)
    .where(and(eq(projectInvitation.id, ref), openInProject(now)))
  return row?.email.toLowerCase() ?? null
}

const openInProject = (now: Date) =>
  and(eq(projectInvitation.status, 'pending'), gt(projectInvitation.expiresAt, now))

/**
 * The page of the newest open invitation to an address, for the operator to pass
 * on. Only a hash of an organisation invitation's token is stored, so it gets a
 * new one, and a link sent before stops working.
 */
export async function reopenInvitation(
  tx: Tx,
  email: string,
  now = new Date(),
): Promise<{ path: string; organizationId: string } | null> {
  const [toOrg] = await tx
    .select()
    .from(orgInvitation)
    .where(and(eq(orgInvitation.email, email), isPending(now)))
    .orderBy(desc(orgInvitation.createdAt))
    .limit(1)
  const [toProject] = await tx
    .select({
      id: projectInvitation.id,
      createdAt: projectInvitation.createdAt,
      organizationId: project.organizationId,
    })
    .from(projectInvitation)
    .innerJoin(project, eq(project.id, projectInvitation.projectId))
    .where(and(eq(sql`lower(${projectInvitation.email})`, email), openInProject(now)))
    .orderBy(desc(projectInvitation.createdAt))
    .limit(1)
  if (toOrg && !(toProject && toProject.createdAt > toOrg.createdAt)) {
    const token = await renewInvitation(tx, toOrg.id, now)
    return { path: `/invitations/${token}`, organizationId: toOrg.organizationId }
  }
  if (!toProject) return null
  return {
    path: `/invitations/project/${toProject.id}`,
    organizationId: toProject.organizationId,
  }
}
