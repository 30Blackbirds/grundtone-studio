import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { assertSameOrigin, parseBody } from '~~/server/lib/org-membership-input'
import { inviteMember, membershipDeps } from '~~/server/lib/org-membership'
import { requireOrgRole } from '~~/server/lib/project-access'
import { ROLES } from '~~/utils/roles'

const bodySchema = z.object({
  email: z.string().email().max(320),
  role: z.enum(ROLES),
  resend: z.boolean().optional(),
  // Instead of the whole team: only these clients, or only these brands.
  clientIds: z.array(z.uuid()).min(1).max(100).optional(),
  projectIds: z.array(z.uuid()).min(1).max(100).optional(),
})

defineRouteMeta({
  openAPI: {
    summary: 'Invites a person to the organization; requires owner.',
    description:
      'The role is for the whole team, or only for the clients in `clientIds` or the brands in `projectIds` (not ' +
      'both). A role for a client is editor or viewer. `emailSent` is false when the invitation is saved but the ' +
      'mail could not be sent. `429` (too_many_invitations) with 200 waiting.',
    tags: ['Org'],
  },
})

export default defineEventHandler(async (event) => {
  // Before anything else: a cross-origin page must not reach the cookie.
  assertSameOrigin(event)
  const orgId = getRouterParam(event, 'orgId')
  if (!orgId) throw createError({ statusCode: 400, statusMessage: 'orgId required' })
  const access = await requireOrgRole(event, orgId, 'owner')
  const body = parseBody(bodySchema, await readBody(event))
  return inviteMember(await membershipDeps(event), event, access.role, orgId, body)
})
