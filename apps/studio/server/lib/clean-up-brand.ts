import { asc, eq } from 'drizzle-orm'
import { db } from '~~/server/db'
import { brandCleanup } from '~~/server/db/schema'
import { removeProjectLink } from '~~/server/lib/authorizer'
import { purgeKeys } from '~~/server/lib/bunny'
import { recordBrandCleanup } from '~~/server/lib/metrics'
import type { ProjectLink } from '~~/server/lib/project-link'
import { deleteObject, listObjects, paths } from '~~/server/lib/storage'

/**
 * A publish or an upload that was on its way when the brand was deleted can put
 * a file there afterwards. So it is done once more after this time, also when
 * nothing failed.
 */
export const SETTLE_MS = 10 * 60 * 1000

/**
 * Removes what a deleted brand left outside the database. Can be run any number
 * of times. Never throws: what fails is done by the next run
 * (server/tasks/brand/clean-up.ts). The log gets ids, never a name or a key.
 */
export async function cleanUpBrand(projectId: string, now = new Date()): Promise<boolean> {
  const failed: string[] = []
  const step = async (name: string, work: () => Promise<unknown>) => {
    try {
      await work()
      return true
    } catch (err) {
      failed.push(name)
      console.error(
        `[brand-clean-up] ${name} of ${projectId} failed: ${(err as Error)?.message ?? String(err)}`,
      )
      return false
    }
  }

  await step('row', async () => {
    const [row] = await db.select().from(brandCleanup).where(eq(brandCleanup.projectId, projectId))
    if (!row) return

    await step('files', async () => {
      const files = await listObjects(paths(projectId).all)
      await Promise.all(files.map(deleteObject))
    })
    await step('cdn', async () => {
      if (!(await purgeKeys(row.keyPrefixes))) throw new Error('not cleared for every key')
    })
    const left: ProjectLink[] = []
    for (const link of row.links) {
      if (!(await step('access', () => removeProjectLink(projectId, link)))) left.push(link)
    }

    if (failed.length === 0 && now.getTime() - row.deletedAt.getTime() >= SETTLE_MS) {
      await db.delete(brandCleanup).where(eq(brandCleanup.projectId, projectId))
    } else if (left.length < row.links.length) {
      await db
        .update(brandCleanup)
        .set({ links: left })
        .where(eq(brandCleanup.projectId, projectId))
    }
  })
  recordBrandCleanup(failed.length ? 'failed' : 'ok')
  return failed.length === 0
}

/** Every brand that has something left, the oldest first. */
export async function cleanUpBrands(now = new Date()): Promise<{ ok: number; failed: number }> {
  const rows = await db
    .select({ id: brandCleanup.projectId })
    .from(brandCleanup)
    .orderBy(asc(brandCleanup.deletedAt))
  const result = { ok: 0, failed: 0 }
  for (const { id } of rows) result[(await cleanUpBrand(id, now)) ? 'ok' : 'failed'] += 1
  return result
}
