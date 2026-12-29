import { createError, defineEventHandler, getRouterParam } from 'h3'
import { z } from 'zod'
import { db } from '~~/server/db'
import { endSession } from '~~/server/lib/oidc/sessions'
import { assertSameOrigin } from '~~/server/lib/org-membership-input'
import { requireOwnSession } from '~~/server/lib/own-session-request'

defineRouteMeta({
  openAPI: {
    summary: "End one of the signed-in person's sessions.",
    description:
      "404 for a session that has ended and for someone else's: the two cannot be told apart.",
    tags: ['Account'],
  },
})

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const { userId } = requireOwnSession(event)
  const id = z.string().uuid().safeParse(getRouterParam(event, 'sessionId'))
  if (!id.success || !(await endSession(db, userId, id.data)))
    throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  return { ok: true }
})
