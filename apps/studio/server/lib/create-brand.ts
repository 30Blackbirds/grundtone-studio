import type { Seeds } from '@grundtone-studio/palette'
import { db } from '~~/server/db'
import { project } from '~~/server/db/schema'
import { claimBrandName, taken } from '~~/server/lib/brand-name'
import { insertDraft } from '~~/server/lib/save-draft'
import { freeSlug, slugify } from '~~/utils/slug'
import { finishTheme } from '~~/utils/theme-source'

export interface NewBrand {
  organizationId: string
  name: string
  slug?: string
  seeds?: Seeds
  userId: string
}

/**
 * Stores a brand, and its first draft when it starts from brand colours. Both or
 * neither.
 */
export async function createBrand({ organizationId, name, slug, seeds, userId }: NewBrand) {
  return db.transaction(async (tx) => {
    const others = await claimBrandName(tx, organizationId, name)

    const [created] = await tx
      .insert(project)
      .values({
        organizationId,
        name,
        slug:
          slug ??
          // A name with no Latin letters or numbers leaves nothing to make it of.
          freeSlug(
            slugify(name) || 'brand',
            others.map((o) => o.slug),
          ),
      })
      .onConflictDoNothing({ target: [project.organizationId, project.slug] })
      .returning()
    if (!created) throw taken('slug_taken', 'That slug is already used in this organization')

    if (!seeds) return { project: created, draft: null }
    const theme = finishTheme({ seeds, overrides: { light: {}, dark: {} } })
    const row = await insertDraft(tx, created.id, theme, userId)
    return { project: created, draft: { version: row.version, theme } }
  })
}
