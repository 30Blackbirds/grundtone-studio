import { eq } from 'drizzle-orm'
import { createError, defineEventHandler, getQuery, getRouterParam } from 'h3'
import { z } from 'zod'
import { db } from '~~/server/db'
import { project } from '~~/server/db/schema'
import { batchCheckProjects } from '~~/server/lib/authorizer'
import { countingSource } from '~~/server/lib/cdn-counts'
import { lastClearedAt } from '~~/server/lib/clear-cdn'
import { lookupOrgById } from '~~/server/lib/org-lookup'
import { orgRoleHelpers, orgRoleOf } from '~~/server/lib/project-access'
import { requirePerson } from '~~/server/lib/require-person'
import { readTeamUse } from '~~/server/lib/team-use'
import { readUsage, USAGE_PERIODS } from '~~/server/lib/usage'
import { NO_CLIENT } from '~~/utils/client-choice'

const querySchema = z.object({
  days: z.coerce.number().pipe(z.literal(USAGE_PERIODS)).default(30),
  client: z.union([z.uuid(), z.literal(NO_CLIENT)]).optional(),
  brand: z.uuid().optional(),
})

defineRouteMeta({
  openAPI: {
    summary: 'What the brands of a team use: calls, data and refusals for each day.',
    description:
      'Sums for the last 7, 30 or 90 days (UTC) and the same number of days before, for the whole team or for one ' +
      'client or brand. Everyone gets the sums of the brands they can see. Apps are listed one by one: an editor ' +
      'of a brand gets its test keys, an owner all of them. `team` is there only for the whole team, for its people.',
    tags: ['Org'],
  },
})

export default defineEventHandler(async (event) => {
  const orgId = getRouterParam(event, 'orgId')
  if (!orgId) throw createError({ statusCode: 400, statusMessage: 'orgId required' })
  requirePerson(event)
  const query = querySchema.safeParse(getQuery(event))
  if (!query.success) {
    throw createError({ statusCode: 400, statusMessage: query.error.issues[0]?.message })
  }
  const { days, client, brand } = query.data
  const role = await orgRoleOf(event, orgId)

  const all = await db
    .select({ id: project.id, clientId: project.clientId })
    .from(project)
    .where(eq(project.organizationId, orgId))
  const allIds = all.map((p) => p.id)
  const [view, edit, admin] = await Promise.all([
    batchCheckProjects(event, allIds, 'can_view'),
    batchCheckProjects(event, allIds, 'can_edit'),
    batchCheckProjects(event, allIds, 'can_admin'),
  ])
  // An outage must not look like brands nobody uses.
  if ([view, edit, admin].some((r) => Object.values(r).includes('unavailable'))) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Permission service unavailable',
      data: { code: 'pdp_unavailable' },
    })
  }

  // Someone with only chosen clients or brands sees what those use. Nobody else gets in.
  if (!role && !Object.values(view).includes('allowed')) {
    throw createError({ statusCode: 403, statusMessage: 'Requires org:viewer' })
  }

  const chosen = all.filter(
    (p) =>
      view[p.id] === 'allowed' &&
      (!client || (p.clientId ?? NO_CLIENT) === client) &&
      (!brand || p.id === brand),
  )
  // Also a brand the caller may not see: which it is, is not told. Zeros would look like
  // brands nobody uses.
  if ((brand || client) && !chosen.length) {
    throw createError({ statusCode: 404, statusMessage: 'No such brand' })
  }
  const brandIds = chosen.map((p) => p.id)
  const wholeTeam = role !== null && !client && !brand

  const [usage, counting, team, cdnClearedAt] = await Promise.all([
    readUsage(
      {
        organizationId: orgId,
        brandIds,
        appBrandIds: brandIds.filter((id) => edit[id] === 'allowed'),
        adminBrandIds: brandIds.filter((id) => admin[id] === 'allowed'),
        teamKeys: !wholeTeam
          ? 'none'
          : orgRoleHelpers.canManageOrgMembers(role)
            ? 'listed'
            : 'sums',
      },
      days,
    ),
    countingSource(),
    wholeTeam
      ? lookupOrgById(event, orgId).then((org) => readTeamUse(orgId, org?.members?.length ?? 0))
      : null,
    wholeTeam ? lastClearedAt(orgId) : null,
  ])
  return { ...usage, counting, team, cdnClearedAt }
})
