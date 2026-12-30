import { createHash } from 'node:crypto'
import { createError } from 'h3'
import { and, eq } from 'drizzle-orm'
import { configVersion } from '~~/server/db/schema'
import type { Tx } from '~~/server/lib/brand-lock'

type Row = typeof configVersion.$inferSelect

/**
 * A mark of what a draft holds. Two drafts with the same theme have the same
 * mark, so saving without a change does not ask anybody to look again. The row
 * must come from the database: Postgres gives the fields one fixed order.
 */
export function revisionOf(row: Pick<Row, 'tokensJson' | 'themeSource'>): string {
  return createHash('sha256')
    .update(JSON.stringify([row.tokensJson, row.themeSource]))
    .digest('hex')
    .slice(0, 16)
}

export const draftChanged = () =>
  createError({
    statusCode: 409,
    statusMessage: 'The draft was changed in the meantime',
    data: { code: 'draft_changed' },
  })

/**
 * Turns the draft into a version, only if it still is the one that was read. The
 * files are made from what was read, so a draft saved after that would give a
 * version whose files and values differ.
 */
export async function promoteDraft(
  tx: Tx,
  draft: Row,
  published: Pick<
    Row,
    'version' | 'publishedAt' | 'publishedBy' | 'publishedByEmail' | 'note' | 'acceptedWarnings'
  >,
): Promise<Row> {
  const [current] = await tx
    .select()
    .from(configVersion)
    .where(and(eq(configVersion.id, draft.id), eq(configVersion.status, 'draft')))
    .for('update')
  if (!current || revisionOf(current) !== revisionOf(draft)) throw draftChanged()
  const [row] = await tx
    .update(configVersion)
    .set({ ...published, status: 'published' })
    .where(eq(configVersion.id, draft.id))
    .returning()
  return row!
}
