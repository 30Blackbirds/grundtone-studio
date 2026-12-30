import { eq, getTableColumns } from 'drizzle-orm'
import { db } from '~~/server/db'
import { client, project } from '~~/server/db/schema'
import { batchCheckProjects } from '~~/server/lib/authorizer'
import { lookupOrgBySlug } from '~~/server/lib/org-lookup'

defineRouteMeta({
  openAPI: {
    summary:
      'Lister projekter for en org (slug→id via central auth, scoped til kalderens medlemskab).',
    description:
      'Lister projekter for en org. Slug oversættes til org-id via den centrale auth-org-API og er scoped til kalderens medlemskab.',
    tags: ['Projects'],
  },
})

export default defineEventHandler(async (event) => {
  const actor = event.context.auth
  if (!actor) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  const { organizationSlug } = getQuery(event)
  if (typeof organizationSlug !== 'string' || !organizationSlug) {
    throw createError({ statusCode: 400, statusMessage: 'organizationSlug required' })
  }

  // Resolve the slug to an org id via the central auth org API. The lookup is
  // scoped to the signed-in user's memberships, so a non-member gets 404.
  const org = await lookupOrgBySlug(event, organizationSlug)
  if (!org) throw createError({ statusCode: 404, statusMessage: 'Organization not found' })

  const projects = await db
    .select({ ...getTableColumns(project), client: { id: client.id, name: client.name } })
    .from(project)
    .leftJoin(client, eq(project.clientId, client.id))
    .where(eq(project.organizationId, org.id))

  // The rule of GET /api/brands: billing gets the name of a client only with a brand
  // they may see.
  const role = org.members?.find((m) => m.userId === actor.sub)?.role
  if (role && role !== 'billing') return projects
  const view = await batchCheckProjects(
    event,
    projects.filter((p) => p.client).map((p) => p.id),
    'can_view',
  )
  return projects.map((p) =>
    view[p.id] === 'allowed' ? p : { ...p, clientId: null, client: null },
  )
})
