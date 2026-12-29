import { defineEventHandler } from 'h3'
import { db } from '~~/server/db'
import { endOtherSessions } from '~~/server/lib/oidc/sessions'
import { assertSameOrigin } from '~~/server/lib/org-membership-input'
import { requireOwnSession } from '~~/server/lib/own-session-request'

defineRouteMeta({
  openAPI: {
    summary: 'Sign the person out everywhere else.',
    description: 'Ends every session of the signed-in person but the one that asks.',
    tags: ['Account'],
  },
})

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const { userId, token } = requireOwnSession(event)
  await endOtherSessions(db, userId, token)
  return { ok: true }
})
