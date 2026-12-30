import { and, eq, ne, sql } from 'drizzle-orm'
import { createError } from 'h3'
import type { db } from '~~/server/db'
import { project } from '~~/server/db/schema'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

const fold = (name: string) => name.trim().normalize('NFC').toLowerCase()

export const taken = (code: string, statusMessage: string) =>
  createError({ statusCode: 409, statusMessage, data: { code } })

/**
 * Refuses a name another brand in the team has, whatever the case. The team's
 * lock is held until the transaction ends, so "is the name free?" and storing it
 * are one step and two people cannot get the same name at the same time.
 * Answers the team's other brands. `own`: the brand that gets the name.
 */
export async function claimBrandName(tx: Tx, organizationId: string, name: string, own?: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`studio.brand-names:${organizationId}`}, 0))`,
  )
  const others = await tx
    .select({ name: project.name, slug: project.slug })
    .from(project)
    .where(and(eq(project.organizationId, organizationId), own ? ne(project.id, own) : undefined))
  if (others.some((o) => fold(o.name) === fold(name))) {
    throw taken('name_taken', 'Another brand has this name')
  }
  return others
}
