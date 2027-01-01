import { createError, defineEventHandler, getQuery, getRouterParam } from 'h3'
import { z } from 'zod'
import { db } from '~~/server/db'
import { everyone, invitationsOf, pageOf, rolesWereRenamed } from '~~/server/lib/people'
import { orgRoleHelpers, requireOrgRole } from '~~/server/lib/project-access'
import { canGiveReach } from '~~/server/lib/reach'
import { requirePerson } from '~~/server/lib/require-person'

const querySchema = z.object({
  q: z.string().trim().max(200).default(''),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
})

defineRouteMeta({
  openAPI: {
    summary: 'The people of a team, what each of them can reach, and waiting invitations.',
    description:
      'For everyone with a role in the team; 50 on a page, searched by name and address with `q`. `role` is null ' +
      'for a person with only chosen clients or brands. Only an owner gets `invitations`, which is null for others ' +
      'and with a separate sign-in service.',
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
  const { role } = await requireOrgRole(event, orgId, 'viewer')
  const owner = orgRoleHelpers.canManageOrgMembers(role)
  const [people, invitations, rolesRenamed] = await Promise.all([
    everyone(db, event, orgId),
    owner ? invitationsOf(db, event, orgId) : null,
    owner ? rolesWereRenamed(db, orgId) : false,
  ])
  return {
    ...pageOf(people, query.data.q, query.data.page),
    invitations,
    rolesRenamed,
    canGiveReach: canGiveReach(),
  }
})
