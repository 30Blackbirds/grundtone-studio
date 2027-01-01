import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { db } from '~~/server/db'
import { assertSameOrigin, parseBody } from '~~/server/lib/org-membership-input'
import { reachUnsupported } from '~~/server/lib/org-membership-local'
import { setClientRole } from '~~/server/lib/people'
import { requireOrgRole } from '~~/server/lib/project-access'
import { canGiveReach } from '~~/server/lib/reach'
import { GIVEN_ROLES } from '~~/utils/roles'

const bodySchema = z.object({ role: z.enum(GIVEN_ROLES) })
const paramsSchema = z.object({
  orgId: z.string().min(1),
  clientId: z.uuid(),
  userId: z.string().min(1).max(200),
})

defineRouteMeta({
  openAPI: {
    summary:
      'Gives a person in the team all brands of one client, or changes the role there. Owner.',
    description:
      'The role is editor or viewer. Brands the client gets later are included. A person the team does not have ' +
      'yet is invited instead: here they give `404`.',
    tags: ['Org'],
  },
})

export default defineEventHandler(async (event) => {
  // Before anything else: a cross-origin page must not reach the cookie.
  assertSameOrigin(event)
  const params = paramsSchema.safeParse({
    orgId: getRouterParam(event, 'orgId'),
    clientId: getRouterParam(event, 'clientId'),
    userId: getRouterParam(event, 'userId'),
  })
  if (!params.success) throw createError({ statusCode: 400, statusMessage: 'Invalid address' })
  await requireOrgRole(event, params.data.orgId, 'owner')
  if (!canGiveReach()) reachUnsupported()
  const { role } = parseBody(bodySchema, await readBody(event))
  await setClientRole(db, event, { ...params.data, role })
  return { role }
})
