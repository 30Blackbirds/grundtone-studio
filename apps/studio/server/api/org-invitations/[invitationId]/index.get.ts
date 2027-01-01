import { createError, defineEventHandler, getRouterParam } from 'h3'
import { db } from '~~/server/db'
import { previewInvitation } from '~~/server/lib/local-orgs'
import { ownsIdentity } from '~~/server/lib/oidc/config'

defineRouteMeta({
  openAPI: {
    summary: 'What an invitation to a team is for, before signing in. Does not use it up.',
    description:
      'Accounts in Studio only. The one-use link is the key; the invited address is never returned. One that is ' +
      'used, old, withdrawn or unknown gives the same `404`.',
    tags: ['Invitations'],
  },
})

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'invitationId')
  const invitation = ownsIdentity() && token ? await previewInvitation(db, token) : null
  if (!invitation) throw createError({ statusCode: 404, statusMessage: 'Invitation not found' })
  return invitation
})
