import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { canCreateProjects, canManageBilling, canManageOrgMembers } from '../../lib/org-role'
import { atLeast, type Role } from '../../utils/roles'
import { db } from '../db'
import { project } from '../db/schema'
import { lookupOrgById } from './org-lookup'
import { checkOrg, checkProject } from './authorizer'

// What a route asks before it does anything: the caller's role in a team, or for one
// brand. The answer comes from the authorizer (authorizer.ts); who may do what with a
// brand is written down in local-authorizer.ts. The roles are in utils/roles.ts.

// The authorizer applies the rank, so one question at the required level answers
// "does the actor meet this bar?".
const PROJECT_ACTION: Record<Role, 'can_view' | 'can_edit' | 'can_admin'> = {
  viewer: 'can_view',
  editor: 'can_edit',
  owner: 'can_admin',
}

// Lightweight org shape. We no longer own the organization table — id is the
// tenant/org id carried on project.organizationId; name/slug are resolved
// best-effort from the central auth service for display.
export interface OrgRef {
  id: string
  name: string
  slug: string
}

// The PDP could not answer. Still fail-closed — nothing is granted — but a 503
// with a stable code, so an outage is not reported to the user (or to support
// and monitoring) as "you have no access" (riff iub38z651y7nr21bovn0683w).
function pdpUnavailable(): never {
  throw createError({
    statusCode: 503,
    statusMessage: 'Permission service unavailable',
    data: { code: 'pdp_unavailable' },
  })
}

export interface ProjectAccess {
  userId: string
  project: typeof project.$inferSelect
  organization: OrgRef
  // Effective role, resolved by probing the PDP from the top down.
  role: Role
}

/**
 * Resolve the effective project role for the current actor by probing the PDP
 * from the highest relation down. Returns null if the actor has no access.
 *
 * Kept as a named export for parity with the old helper; endpoints should
 * prefer requireProjectAccess. The first two positional args mirror the old
 * (userId, projectId) call for the test surface, but the decision is the
 * PDP's — userId must equal the JWT sub (the PDP scopes by the bearer token).
 */
export async function resolveProjectRole(event: H3Event, projectId: string): Promise<Role | null> {
  for (const role of ['owner', 'editor', 'viewer'] as const) {
    const verdict = await checkProject(event, projectId, PROJECT_ACTION[role])
    if (verdict === 'unavailable') pdpUnavailable()
    if (verdict === 'allowed') return role
  }
  return null
}

/**
 * Verify the current request has access to a project at minimum `min` role.
 * Returns project + effective role + a lightweight org ref. Throws 401/403/404.
 */
export async function requireProjectAccess(
  event: H3Event,
  projectId: string,
  min: Role = 'viewer',
): Promise<ProjectAccess> {
  const actor = event.context.auth
  if (!actor) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  const [proj] = await db.select().from(project).where(eq(project.id, projectId))
  if (!proj) throw createError({ statusCode: 404, statusMessage: 'Project not found' })

  // One Check at the required bar — the PDP applies the role hierarchy.
  const verdict = await checkProject(event, projectId, PROJECT_ACTION[min])
  if (verdict === 'unavailable') pdpUnavailable()
  if (verdict !== 'allowed') {
    throw createError({ statusCode: 403, statusMessage: `Requires project:${min}` })
  }

  // Resolve the precise role for callers that branch on it (and to keep the
  // ProjectAccess shape meaningful). This costs at most two extra Checks above
  // `min`; admin endpoints (the common write path) already pass min='owner'.
  const role = (await resolveProjectRole(event, projectId)) ?? min

  const org = await lookupOrgById(event, proj.organizationId)

  return {
    userId: actor.sub,
    project: proj,
    organization: org ?? { id: proj.organizationId, name: '', slug: '' },
    role,
  }
}

export interface OrgAccess {
  userId: string
  organizationId: string
  role: Role
}

/**
 * Verify the current request has membership in the given org at minimum `min`
 * role. The PDP adjudicates; `role` in the result is the lowest relation that
 * passed (the precise role isn't needed by callers beyond the gate, but we
 * resolve it top-down for completeness).
 */
export async function requireOrgRole(
  event: H3Event,
  organizationId: string,
  min: Role = 'viewer',
): Promise<OrgAccess> {
  const actor = event.context.auth
  if (!actor) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  // The authorizer answers for one exact role (an owner is not "viewer" to it), so the
  // role is found first and then compared by rank.
  const role = await orgRoleOf(event, organizationId)
  if (!role || !atLeast(role, min)) {
    throw createError({ statusCode: 403, statusMessage: `Requires org:${min}` })
  }

  return { userId: actor.sub, organizationId, role }
}

/** The caller's role in a team; null for someone outside it or with only some of its brands. */
export async function orgRoleOf(event: H3Event, orgId: string): Promise<Role | null> {
  for (const role of ['owner', 'editor', 'viewer'] as const) {
    const verdict = await checkOrg(event, orgId, role)
    if (verdict === 'unavailable') pdpUnavailable()
    if (verdict === 'allowed') return role
  }
  return null
}

export const orgRoleHelpers = {
  canManageOrgMembers,
  canManageBilling,
  canCreateProjects,
}

/**
 * Whether the caller may know who and what else is in the team. Not someone who was given
 * only a client or a brand. A key may: an owner made it.
 */
export async function seesTeam(event: H3Event, orgId: string): Promise<boolean> {
  if (event.context.auth?.sub.startsWith('machine:')) return true
  return (await orgRoleOf(event, orgId)) !== null
}
