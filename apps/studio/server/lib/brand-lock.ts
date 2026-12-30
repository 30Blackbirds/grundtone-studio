import { sql } from 'drizzle-orm'
import { db } from '../db'

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Runs `work` with nobody else changing what the brand has live, in this process
 * or another. Everything in `work` that touches the database must use `tx`: a
 * second connection for each waiting publish could empty the pool.
 */
export function withBrandLock<T>(projectId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local lock_timeout = '15s'`)
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`studio.live:${projectId}`}, 0))`,
    )
    return work(tx)
  })
}
