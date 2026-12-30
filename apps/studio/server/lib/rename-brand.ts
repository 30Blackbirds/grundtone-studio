import { eq } from 'drizzle-orm'
import { db } from '~~/server/db'
import { project } from '~~/server/db/schema'
import { claimBrandName } from '~~/server/lib/brand-name'

/**
 * Only the name. The address (slug), the keys and the files stay, so links and
 * apps keep working. `undefined` when the brand is gone.
 */
export async function renameBrand(brand: { id: string; organizationId: string }, name: string) {
  return db.transaction(async (tx) => {
    await claimBrandName(tx, brand.organizationId, name, brand.id)
    const [renamed] = await tx
      .update(project)
      .set({ name, updatedAt: new Date() })
      .where(eq(project.id, brand.id))
      .returning({ id: project.id, slug: project.slug, name: project.name })
    return renamed
  })
}
