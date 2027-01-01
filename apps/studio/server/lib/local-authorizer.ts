import type { H3Event } from 'h3'
import { and, eq, inArray } from 'drizzle-orm'
import { atLeast, highestRole, isRole, type Role } from '../../utils/roles'
import { clientMember, orgMember, project, projectMachineGrant, projectMember } from '../db/schema'
import { isDevBypassSubject } from './dev-auth-bypass'
import type { Authorizer } from './authorizer'
import type { PdpVerdict, ProjectAction } from './pdp'

// The LOCAL authorizer: the same questions pdp.ts asks the permissions service,
// answered from studio's own Postgres (AUTHORIZER=local).
//
// 🔴 THIS IS THE ONE PLACE THAT SAYS WHO MAY DO WHAT WITH A BRAND. A person has the
// highest of three roles on it: the one in the team, the one for the brand's client and
// the one for the brand alone. Then
//
//   can_view    any role
//   can_edit    editor or owner; also a secret key on the brand it was made for
//   can_admin   owner
//
// Where the roles live:
//   team          org_member
//   client        client_member, through project.clientId
//   brand alone   project_member
//   secret key    project_machine_grant (editor only)
//
// Same three outcomes as pdp.ts: a database error is `unavailable`, never
// `allowed` and never `denied`, so an outage still reads as a 503.

const MACHINE_PREFIX = 'machine:'

// Loaded on first use, not at import: server/db throws when DATABASE_URL is
// unset, and every module that imports authorizer.ts would otherwise need a
// database to be imported, including under AUTHORIZER=pdp and in unit tests.
async function database() {
  return (await import('../db')).db
}

function getActor(event: H3Event) {
  return event.context.auth ?? null
}

function unavailable(err: unknown, helper: string): 'unavailable' {
  console.error(`[authz:local] ${helper} could not be answered:`, (err as Error)?.message ?? err)
  return 'unavailable'
}

export interface BrandGrants {
  team: string | null
  client: string | null
  brand: string | null
}

const NEEDS = { can_view: 'viewer', can_edit: 'editor', can_admin: 'owner' } as const

/** The role a person has on a brand. A name nobody knows gives nothing. */
export function roleOnBrand({ team, client, brand }: BrandGrants): Role | null {
  return highestRole([team, client, brand].filter(isRole))
}

export function projectAllows(grants: BrandGrants, action: ProjectAction): boolean {
  const role = roleOnBrand(grants)
  return role !== null && atLeast(role, NEEDS[action])
}

/** A machine principal is editor on the projects it was granted, nothing more. */
export function machineAllows(granted: boolean, action: ProjectAction): boolean {
  return granted && (action === 'can_edit' || action === 'can_view')
}

async function userGrants(userId: string, projectIds: string[]): Promise<Map<string, BrandGrants>> {
  const rows = await (
    await database()
  )
    .select({
      projectId: project.id,
      team: orgMember.role,
      client: clientMember.role,
      brand: projectMember.role,
    })
    .from(project)
    .leftJoin(
      orgMember,
      and(eq(orgMember.organizationId, project.organizationId), eq(orgMember.userId, userId)),
    )
    .leftJoin(
      clientMember,
      and(eq(clientMember.clientId, project.clientId), eq(clientMember.userId, userId)),
    )
    .leftJoin(
      projectMember,
      and(eq(projectMember.projectId, project.id), eq(projectMember.userId, userId)),
    )
    .where(inArray(project.id, projectIds))
  return new Map(rows.map(({ projectId, ...grants }) => [projectId, grants]))
}

async function machineGrants(keyId: string, projectIds: string[]): Promise<Set<string>> {
  const rows = await (
    await database()
  )
    .select({ projectId: projectMachineGrant.projectId })
    .from(projectMachineGrant)
    .where(
      and(
        eq(projectMachineGrant.apiKeyId, keyId),
        inArray(projectMachineGrant.projectId, projectIds),
      ),
    )
  return new Set(rows.map((r) => r.projectId))
}

async function decideProjects(
  sub: string,
  projectIds: string[],
  action: ProjectAction,
): Promise<Record<string, 'allowed' | 'denied'>> {
  const result: Record<string, 'allowed' | 'denied'> = {}
  if (sub.startsWith(MACHINE_PREFIX)) {
    const granted = await machineGrants(sub.slice(MACHINE_PREFIX.length), projectIds)
    for (const id of projectIds) {
      result[id] = machineAllows(granted.has(id), action) ? 'allowed' : 'denied'
    }
    return result
  }
  const grants = await userGrants(sub, projectIds)
  for (const id of projectIds) {
    // A project that does not exist has no grants: denied, as in the model.
    const g = grants.get(id) ?? { team: null, client: null, brand: null }
    result[id] = projectAllows(g, action) ? 'allowed' : 'denied'
  }
  return result
}

function isUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
}

export const localAuthorizer: Authorizer = {
  async checkProject(event, projectId, action) {
    const actor = getActor(event)
    if (!actor) return 'denied'
    if (isDevBypassSubject(event, actor.sub)) return 'allowed'
    // A malformed id would make Postgres throw on the uuid column, and that
    // would read as an outage. It names no project, so it grants nothing.
    if (!isUuid(projectId)) return 'denied'
    try {
      return (await decideProjects(actor.sub, [projectId], action))[projectId] ?? 'denied'
    } catch (err) {
      return unavailable(err, 'checkProject')
    }
  },

  async checkOrg(event, orgId, role): Promise<PdpVerdict> {
    const actor = getActor(event)
    if (!actor) return 'denied'
    if (isDevBypassSubject(event, actor.sub)) return 'allowed'
    // Org roles are user relations only; a machine key never holds one.
    if (actor.sub.startsWith(MACHINE_PREFIX)) return 'denied'
    try {
      const [row] = await (
        await database()
      )
        .select({ role: orgMember.role })
        .from(orgMember)
        .where(and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, actor.sub)))
      return row?.role === role ? 'allowed' : 'denied'
    } catch (err) {
      return unavailable(err, 'checkOrg')
    }
  },

  async batchCheckProjects(event, projectIds, action) {
    const actor = getActor(event)
    const result: Record<string, PdpVerdict> = {}
    for (const id of projectIds) result[id] = 'denied'
    if (!actor || projectIds.length === 0) return result
    if (isDevBypassSubject(event, actor.sub)) {
      for (const id of projectIds) result[id] = 'allowed'
      return result
    }
    const valid = projectIds.filter(isUuid)
    if (valid.length === 0) return result
    try {
      return { ...result, ...(await decideProjects(actor.sub, valid, action)) }
    } catch (err) {
      // Same as pdp.ts: one failure marks the whole batch, never `allowed`.
      const outcome = unavailable(err, 'batchCheckProjects')
      for (const id of projectIds) result[id] = outcome
      return result
    }
  },

  // ─── writes: throw on failure, like pdp.ts, so callers roll back ─────────

  async grantProjectRole(_event, projectId, subject, role) {
    // The invite-accept endpoint writes the same row with the member's email
    // right after this; it upserts, so the two writes agree.
    await (
      await database()
    )
      .insert(projectMember)
      .values({ projectId, userId: subject, role })
      .onConflictDoUpdate({
        target: [projectMember.projectId, projectMember.userId],
        set: { role },
      })
  },

  async revokeProjectRole(_event, projectId, subject, role) {
    await (
      await database()
    )
      .delete(projectMember)
      .where(
        and(
          eq(projectMember.projectId, projectId),
          eq(projectMember.userId, subject),
          eq(projectMember.role, role),
        ),
      )
  },

  async grantMachineProjectRole(_event, projectId, keyId, role) {
    // The table refuses anything but editor (check constraint), the same
    // least-privilege line the permissions model draws.
    await (
      await database()
    )
      .insert(projectMachineGrant)
      .values({ projectId, apiKeyId: keyId, role })
      .onConflictDoNothing()
  },

  async revokeMachineProjectRole(_event, projectId, keyId, role) {
    await (
      await database()
    )
      .delete(projectMachineGrant)
      .where(
        and(
          eq(projectMachineGrant.projectId, projectId),
          eq(projectMachineGrant.apiKeyId, keyId),
          eq(projectMachineGrant.role, role),
        ),
      )
  },

  async linkProjectToOrg() {
    // project.organizationId already is the link, and the role in the team already counts
    // on the new brand.
  },

  async removeProjectLink() {
    // The rows went with the project (on delete cascade).
  },
}
