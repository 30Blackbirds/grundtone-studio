import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { renameOrganization } from '~~/server/lib/org-membership'
import { assertSameOrigin } from '~~/server/lib/org-membership-input'

const bodySchema = z.object({ name: z.string().trim().min(1).max(200) })

defineRouteMeta({
  openAPI: {
    summary: 'Renames a team; its address stays. Needs owner (accounts in Studio only).',
    tags: ['Org'],
  },
})

export default defineEventHandler(async (event) => {
  // Before anything else: a cross-origin page must not reach the cookie.
  assertSameOrigin(event)
  if (!event.context.auth) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  const orgId = getRouterParam(event, 'orgId')
  if (!orgId) throw createError({ statusCode: 400, statusMessage: 'orgId required' })
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message })
  }
  return renameOrganization(event, orgId, parsed.data.name)
})
