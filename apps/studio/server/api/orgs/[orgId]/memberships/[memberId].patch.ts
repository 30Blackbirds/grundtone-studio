import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { assertSameOrigin, parseBody } from '~~/server/lib/org-membership-input'
import { changeMemberRole, membershipDeps } from '~~/server/lib/org-membership'
import { requireOrgRole } from '~~/server/lib/project-access'
import { ROLES } from '~~/utils/roles'

// `memberId` is auth's member id, as the members page has it.

// Null: no longer the whole team, only the clients and brands the person was given.
const bodySchema = z.object({ role: z.enum(ROLES).nullable() })

defineRouteMeta({
  openAPI: { summary: "Changes a member's org role; requires owner.", tags: ['Org'] },
})

export default defineEventHandler(async (event) => {
  // Before anything else: a cross-origin page must not reach the cookie.
  assertSameOrigin(event)
  const orgId = getRouterParam(event, 'orgId')
  const memberId = getRouterParam(event, 'memberId')
  if (!orgId || !memberId) {
    throw createError({ statusCode: 400, statusMessage: 'orgId and memberId required' })
  }
  const access = await requireOrgRole(event, orgId, 'owner')
  const { role } = parseBody(bodySchema, await readBody(event))
  return changeMemberRole(await membershipDeps(event), event, access.role, orgId, memberId, role)
})
