import { createError, defineEventHandler, getRouterParam } from 'h3'
import { assertSameOrigin } from '~~/server/lib/org-membership-input'
import { declineInvitation } from '~~/server/lib/org-membership'

defineRouteMeta({
  openAPI: {
    summary: 'Says no to an invitation to a team, for good (accounts in Studio only).',
    tags: ['Org'],
  },
})

export default defineEventHandler(async (event) => {
  // Before anything else: a cross-origin page must not reach the cookie.
  assertSameOrigin(event)
  if (!event.context.auth) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  const invitationId = getRouterParam(event, 'invitationId')
  if (!invitationId) throw createError({ statusCode: 400, statusMessage: 'invitationId required' })
  return declineInvitation(event, invitationId)
})
