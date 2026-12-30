import { db } from '~~/server/db'
import { project } from '~~/server/db/schema'
import { claimBrandName, taken } from '~~/server/lib/brand-name'
import { resolveClient, type ClientChoice } from '~~/server/lib/clients'
import { insertDraft } from '~~/server/lib/save-draft'
import { freeSlug, slugify } from '~~/utils/slug'
import type { StoredTheme } from '~~/utils/theme-source'

export interface NewBrand {
  organizationId: string
  name: string
  slug?: string
  client?: ClientChoice | null
  theme?: StoredTheme | null
  userId: string
}

/**
 * Stores a brand, and its first draft when it starts with a theme. Both or neither.
 */
export async function createBrand({ organizationId, name, slug, client, theme, userId }: NewBrand) {
  return db.transaction(async (tx) => {
    const others = await claimBrandName(tx, organizationId, name)

    const owner = client ? await resolveClient(tx, organizationId, client) : null

    const [created] = await tx
      .insert(project)
      .values({
        organizationId,
        name,
        clientId: owner?.id,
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

    if (!theme) return { project: created, client: owner, draft: null }
    const row = await insertDraft(tx, created.id, theme, userId)
    return { project: created, client: owner, draft: { version: row.version, theme } }
  })
}
