import { eq } from 'drizzle-orm'
import { createError, type H3Event } from 'h3'
import { db } from '~~/server/db'
import { project } from '~~/server/db/schema'
import { grantProjectRole, linkProjectToOrg } from '~~/server/lib/authorizer'
import { deleteBrand } from '~~/server/lib/delete-brand'
import { evaluateProjectQuota, getStudioEntitlements } from '~~/server/lib/entitlements'
import { recordQuotaDenial, recordQuotaFailOpen } from '~~/server/lib/metrics'

// The two steps around storing a brand, the same for a new one and a copy.

/**
 * Refuses when the team may have no more brands. The limit comes from account, the
 * count lives here. Fails open when entitlements are unavailable: no team can be
 * locked out by an outage. Only a new brand is refused, never one that exists.
 */
export async function assertRoomForBrand(organizationId: string): Promise<void> {
  const entitlements = await getStudioEntitlements(organizationId)
  const count = await db.$count(project, eq(project.organizationId, organizationId))
  const verdict = evaluateProjectQuota(entitlements, count)
  // Counts only TRUE unavailability. The self-host provider always answers, so
  // null is an installed provider that could not.
  if (entitlements === null) recordQuotaFailOpen('studio.projects', 'entitlements_unavailable')
  if (verdict.allowed) return
  const full = verdict.reason === 'quota_exceeded'
  if (full) recordQuotaDenial('studio.projects')
  throw createError({
    statusCode: 403,
    statusMessage: full ? 'Project quota reached for this plan' : 'Organization is suspended',
    data: {
      code: verdict.reason,
      limit: full ? verdict.limit : undefined,
      planKey: entitlements?.planKey,
    },
  })
}

/**
 * Links a new brand to its team, so team roles count, and makes its maker an admin.
 * A brand nobody can manage is of no use: when it fails, the brand goes again.
 */
export async function openToTeam(
  event: H3Event,
  brand: { id: string; organizationId: string },
  userId: string,
): Promise<void> {
  try {
    await linkProjectToOrg(event, brand.id, brand.organizationId)
    await grantProjectRole(event, brand.id, userId, 'admin')
  } catch (err) {
    await deleteBrand(brand, userId)
    throw createError({
      statusCode: 502,
      statusMessage: 'Failed to register project permissions',
      cause: err,
    })
  }
}
