import { and, desc, eq, inArray, notInArray } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '~~/server/db'
import { activeVersion, auditLog, client, configVersion, project } from '~~/server/db/schema'
import type { AuditAction } from '~~/utils/audit-actions'
import { batchCheckProjects } from '~~/server/lib/authorizer'
import { assembleBrands } from '~~/server/lib/brands'
import { lookupOrgBySlug } from '~~/server/lib/org-lookup'
import { orgRoleHelpers, type OrgRole } from '~~/server/lib/project-access'

const ACTIVITY_LIMIT = 8

// Kept out of the short list of latest changes. Draft saves and uploads are
// frequent editing steps: they stay in the full log, but one row per step would
// push publishes and changes to people out of 8 rows. Filtered in SQL, so the
// limit still returns 8 rows that matter.
export const FEED_EXCLUDED_ACTIONS: readonly AuditAction[] = [
  'config.draft_saved',
  'asset.font_uploaded',
  'asset.logo_uploaded',
  'asset.icon_uploaded',
  // Accountability entry, not a change to a brand.
  'audit.exported',
]

const querySchema = z.object({ organizationSlug: z.string().min(1) })

defineRouteMeta({
  openAPI: {
    summary: 'The brands of a team with their state, and the latest changes.',
    description:
      'Lists the brands the caller may see in one team: client, live version, waiting draft, main ' +
      'colour and number of contrast warnings, and the clients of the team. The latest changes are included for managers and owners, ' +
      'the same rule as the full log.',
    tags: ['Projects'],
  },
})

export default defineEventHandler(async (event) => {
  const actor = event.context.auth
  if (!actor) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  const query = querySchema.safeParse(getQuery(event))
  if (!query.success) {
    throw createError({ statusCode: 400, statusMessage: 'organizationSlug required' })
  }

  // Scoped to the caller's own teams, so someone outside the team gets 404.
  const org = await lookupOrgBySlug(event, query.data.organizationSlug)
  if (!org) throw createError({ statusCode: 404, statusMessage: 'Organization not found' })
  const role = (org.members?.find((m) => m.userId === actor.sub)?.role ?? null) as OrgRole | null

  const [all, clients] = await Promise.all([
    db
      .select({
        id: project.id,
        slug: project.slug,
        name: project.name,
        clientId: project.clientId,
      })
      .from(project)
      .where(eq(project.organizationId, org.id)),
    db
      .select({ id: client.id, name: client.name })
      .from(client)
      .where(eq(client.organizationId, org.id)),
  ])
  const allIds = all.map((p) => p.id)
  const [view, edit] = await Promise.all([
    batchCheckProjects(event, allIds, 'can_view'),
    batchCheckProjects(event, allIds, 'can_edit'),
  ])
  // An outage must not look like a team without brands.
  if ([view, edit].some((r) => Object.values(r).includes('unavailable'))) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Permission service unavailable',
      data: { code: 'pdp_unavailable' },
    })
  }

  const projects = all.filter((p) => view[p.id] === 'allowed')
  const ids = projects.map((p) => p.id)
  const [live, drafts] = ids.length
    ? await Promise.all([
        db
          .select({
            projectId: activeVersion.projectId,
            version: configVersion.version,
            publishedAt: configVersion.publishedAt,
            tokensJson: configVersion.tokensJson,
          })
          .from(activeVersion)
          .innerJoin(configVersion, eq(activeVersion.configVersionId, configVersion.id))
          .where(inArray(activeVersion.projectId, ids)),
        db
          .select({ projectId: configVersion.projectId, tokensJson: configVersion.tokensJson })
          .from(configVersion)
          .where(and(inArray(configVersion.projectId, ids), eq(configVersion.status, 'draft'))),
      ])
    : [[], []]

  const activity =
    role && orgRoleHelpers.canManageOrgMembers(role)
      ? await db
          .select({
            id: auditLog.id,
            action: auditLog.action,
            actorEmail: auditLog.actorEmail,
            targetType: auditLog.targetType,
            targetId: auditLog.targetId,
            targetLabel: auditLog.targetLabel,
            createdAt: auditLog.createdAt,
          })
          .from(auditLog)
          .where(
            and(
              eq(auditLog.organizationId, org.id),
              notInArray(auditLog.action, [...FEED_EXCLUDED_ACTIONS]),
            ),
          )
          .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
          .limit(ACTIVITY_LIMIT)
      : []

  // The rule of POST /api/projects: everyone in the team but billing.
  const canCreate = Boolean(role && role !== 'billing')
  const usedClients = new Set(projects.map((p) => p.clientId))
  return assembleBrands({
    canCreate,
    canRenameClients: Boolean(role && orgRoleHelpers.canManageOrgMembers(role)),
    canDeleteClients: role === 'owner',
    // Whoever makes brands chooses among all of them. Nobody else gets the name of a
    // client whose brands they cannot see.
    clients: clients.filter((c) => canCreate || usedClients.has(c.id)),
    projects,
    live,
    drafts,
    editable: new Set(ids.filter((id) => edit[id] === 'allowed')),
    activity,
  })
})
