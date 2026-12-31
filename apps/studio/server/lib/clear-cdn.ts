import { and, desc, eq, isNull } from 'drizzle-orm'
import { db } from '~~/server/db'
import { apiKey, auditLog, project } from '~~/server/db/schema'
import { purgeKeys } from './bunny'
import { forgetBrand } from './served'

// Clearing the CDN by hand, for every brand of a team. A publish clears by itself
// (served.ts); this is for when an old look stays anyway.

/** Bunny.net gets a call for each key, and a big team has many. */
const KEYS_AT_ONCE = 20

/** Clears the files of this team and no other. `cleared` is false when the CDN did not do it for all. */
export async function clearTeamCdn(
  organizationId: string,
): Promise<{ keys: number; cleared: boolean }> {
  const keys = await db
    .select({ brandId: project.id, keyHash: apiKey.keyHash, keyPrefix: apiKey.keyPrefix })
    .from(apiKey)
    .innerJoin(project, eq(apiKey.projectId, project.id))
    .where(and(eq(project.organizationId, organizationId), isNull(apiKey.revokedAt)))
  // Studio's own copy first: the CDN would fetch the old file from it again.
  for (const { brandId, keyHash } of keys) forgetBrand(brandId, [keyHash])
  const prefixes = [...new Set(keys.map((key) => key.keyPrefix))]
  let cleared = true
  for (let i = 0; i < prefixes.length; i += KEYS_AT_ONCE) {
    if (!(await purgeKeys(prefixes.slice(i, i + KEYS_AT_ONCE)))) cleared = false
  }
  return { keys: keys.length, cleared }
}

/** When a person last cleared it. A publish is not counted. */
export async function lastClearedAt(organizationId: string): Promise<string | null> {
  const [last] = await db
    .select({ at: auditLog.createdAt })
    .from(auditLog)
    .where(and(eq(auditLog.organizationId, organizationId), eq(auditLog.action, 'cdn.cleared')))
    .orderBy(desc(auditLog.createdAt))
    .limit(1)
  return last?.at.toISOString() ?? null
}
