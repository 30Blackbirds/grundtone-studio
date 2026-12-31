import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'
import { recordAuditEvent } from '~~/server/lib/audit'
import { hasCdn } from '~~/server/lib/bunny'
import { clearTeamCdn } from '~~/server/lib/clear-cdn'
import { requireOrgRole } from '~~/server/lib/project-access'
import { SlidingWindowRateLimiter } from '~~/server/lib/rate-limit'
import { requirePerson } from '~~/server/lib/require-person'

defineRouteMeta({
  openAPI: {
    summary: 'Clears what the CDN keeps for the brands of a team. Needs owner of the team.',
    description:
      'At most once a minute: `429` with `Retry-After`. `409` (no_cdn) when Studio has no CDN to clear. `502` ' +
      '(cdn_failed) when the CDN did not clear everything; it can be tried again at once.',
    tags: ['Org'],
  },
})

const limiter = new SlidingWindowRateLimiter(60_000)

export default defineEventHandler(async (event) => {
  const orgId = getRouterParam(event, 'orgId')
  if (!orgId) throw createError({ statusCode: 400, statusMessage: 'orgId required' })
  requirePerson(event)
  await requireOrgRole(event, orgId, 'owner')
  if (!hasCdn()) {
    throw createError({
      statusCode: 409,
      statusMessage: 'No CDN to clear',
      data: { code: 'no_cdn' },
    })
  }
  const limit = limiter.check(orgId, 1)
  if (!limit.ok) {
    setHeader(event, 'Retry-After', Math.ceil((limit.resetAt - Date.now()) / 1000))
    throw createError({
      statusCode: 429,
      statusMessage: 'The CDN can be cleared once a minute',
      data: { code: 'cdn_cleared_recently' },
    })
  }

  let result: Awaited<ReturnType<typeof clearTeamCdn>> | undefined
  try {
    result = await clearTeamCdn(orgId)
  } finally {
    if (!result?.cleared) limiter.reset(orgId)
  }
  if (!result.cleared) {
    throw createError({
      statusCode: 502,
      statusMessage: 'The CDN did not clear everything',
      data: { code: 'cdn_failed' },
    })
  }
  await recordAuditEvent(event, {
    organizationId: orgId,
    action: 'cdn.cleared',
    after: { keys: result.keys },
  })
  return { clearedAt: new Date().toISOString() }
})
