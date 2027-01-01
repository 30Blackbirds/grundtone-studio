import { eq, getTableColumns } from 'drizzle-orm'
import { db } from '~~/server/db'
import { client, project } from '~~/server/db/schema'
import { batchCheckProjects } from '~~/server/lib/authorizer'
import { lookupOrgBySlug } from '~~/server/lib/org-lookup'

defineRouteMeta({
  openAPI: {
    summary: 'Lister de projekter i en org, som kalderen må se.',
    description:
      'Lister de projekter i en org, som kalderen må se. 404, når kalderen intet kan åbne i den.',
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

  const view = await batchCheckProjects(
    event,
    projects.map((p) => p.id),
    'can_view',
  )
  // An outage must not look like a team without brands.
  if (Object.values(view).includes('unavailable')) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Permission service unavailable',
      data: { code: 'pdp_unavailable' },
    })
  }
  return projects.filter((p) => view[p.id] === 'allowed')
})
