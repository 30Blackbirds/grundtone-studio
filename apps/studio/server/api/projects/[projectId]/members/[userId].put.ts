import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { db } from '~~/server/db'
import { assertSameOrigin, parseBody } from '~~/server/lib/org-membership-input'
import { setBrandRole } from '~~/server/lib/people'
import { requireProjectAccess } from '~~/server/lib/project-access'
import { requirePerson } from '~~/server/lib/require-person'
import { ROLES } from '~~/utils/roles'

const bodySchema = z.object({ role: z.enum(ROLES) })

defineRouteMeta({
  openAPI: {
    summary:
      'Gives a person in the team this brand, or changes the role on it, without an invitation.',
    description:
      'Needs owner. A person the team does not have yet is invited instead: here they give `404`. The role in the ' +
      'team still counts when it is higher.',
    tags: ['Members'],
  },
})

export default defineEventHandler(async (event) => {
  // Before anything else: a cross-origin page must not reach the cookie.
  assertSameOrigin(event)
  const projectId = getRouterParam(event, 'projectId')
  const userId = getRouterParam(event, 'userId')
  if (!projectId || !userId || userId.length > 200) {
    throw createError({ statusCode: 400, statusMessage: 'projectId and userId required' })
  }
  requirePerson(event)
  const { project } = await requireProjectAccess(event, projectId, 'owner')
  const { role } = parseBody(bodySchema, await readBody(event))
  await setBrandRole(db, event, { orgId: project.organizationId, brand: project, userId, role })
  return { role }
})
