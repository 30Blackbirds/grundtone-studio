import type { Seeds } from '@grundtone-studio/palette'
import { eq, sql } from 'drizzle-orm'
import { createError } from 'h3'
import { db } from '~~/server/db'
import { project } from '~~/server/db/schema'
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
 * neither. The team's lock makes "is the name free?" and the insert one step, so
 * two people cannot get the same name at the same time.
 */
export async function createBrand({ organizationId, name, slug, seeds, userId }: NewBrand) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`studio.brand-names:${organizationId}`}, 0))`,
    )
    const others = await tx
      .select({ name: project.name, slug: project.slug })
      .from(project)
      .where(eq(project.organizationId, organizationId))
    if (others.some((o) => sameName(o.name, name))) {
      throw taken('name_taken', 'Another brand has this name')
    }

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

const fold = (name: string) => name.trim().normalize('NFC').toLowerCase()
const sameName = (a: string, b: string) => fold(a) === fold(b)

const taken = (code: string, statusMessage: string) =>
  createError({ statusCode: 409, statusMessage, data: { code } })
