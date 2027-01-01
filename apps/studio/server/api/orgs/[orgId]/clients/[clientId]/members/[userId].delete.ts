import { createError, defineEventHandler, getRouterParam } from 'h3'
import { z } from 'zod'
import { db } from '~~/server/db'
import { assertSameOrigin } from '~~/server/lib/org-membership-input'
import { setClientRole } from '~~/server/lib/people'
import { requireOrgRole } from '~~/server/lib/project-access'

defineRouteMeta({
  openAPI: {
    summary: 'Takes a client and its brands away from a person. Owner.',
    tags: ['Org'],
  },
})

export default defineEventHandler(async (event) => {
  // Before anything else: a cross-origin page must not reach the cookie.
  assertSameOrigin(event)
  const orgId = getRouterParam(event, 'orgId')
  const clientId = z.uuid().safeParse(getRouterParam(event, 'clientId'))
  const userId = getRouterParam(event, 'userId')
  if (!orgId || !userId || !clientId.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid address' })
  }
  await requireOrgRole(event, orgId, 'owner')
  await setClientRole(db, event, { orgId, clientId: clientId.data, userId, role: null })
  return { ok: true }
})
