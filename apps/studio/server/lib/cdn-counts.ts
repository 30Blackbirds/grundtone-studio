import { eq, inArray } from 'drizzle-orm'
import { db } from '~~/server/db'
import { apiKey, cdnLogRead } from '~~/server/db/schema'
import { hashApiKey } from './api-keys'
import { hasCdn } from './bunny'
import { bunnyLog, LOG_KEPT_MS, type CdnCall, type CdnLog } from './bunny-log'
import { addToSaved, CallSums, isRefusal, kindOfFile, utcDay } from './call-counts'

// Behind a CDN, Studio sees only the calls the CDN does not answer itself. Once
// an hour the others are read from the log of the CDN and added next to Studio's
// own, so the two together are every call and none is there twice.

const HOUR_MS = 60 * 60 * 1000
/** What happened just now may not be in the log yet. */
const LATE_MS = 10 * 60 * 1000

const PUBLIC_FILE = /^\/k\/([^/?#]+)\/([^?#]+)/

/** Keys in one question: Postgres takes 65,535 values, and anybody can make up keys. */
const KEYS_AT_ONCE = 10_000

/** Sums by the hash of a key: which key it is, is looked up when they are saved. */
export class CdnSums {
  private readonly sums = new CallSums()
  private readonly hashes = new Map<string, string>()

  add = (call: CdnCall): void => {
    const [, key, file] = PUBLIC_FILE.exec(call.path) ?? []
    if (!key || !file) return
    let hash = this.hashes.get(key)
    if (!hash) this.hashes.set(key, (hash = hashApiKey(key)))
    this.sums.add({
      keyId: hash,
      day: utcDay(new Date(call.timestamp)),
      kind: kindOfFile(file),
      source: 'cdn',
      calls: 1,
      refused: isRefusal(call.statusCode) ? 1 : 0,
      bytes: call.bytesSent,
    })
  }

  /** With the id of each key. Those of a key Studio does not know are left out. */
  async rows(tx: Pick<typeof db, 'select'>) {
    const hashes = [...this.hashes.values()]
    const ids = new Map<string, string>()
    for (let i = 0; i < hashes.length; i += KEYS_AT_ONCE) {
      const known = await tx
        .select({ id: apiKey.id, keyHash: apiKey.keyHash })
        .from(apiKey)
        .where(inArray(apiKey.keyHash, hashes.slice(i, i + KEYS_AT_ONCE)))
      for (const key of known) ids.set(key.keyHash, key.id)
    }
    const sums = new CallSums()
    for (const sum of this.sums.rows()) {
      const keyId = ids.get(sum.keyId)
      if (keyId) sums.add({ ...sum, keyId })
    }
    return sums.rows()
  }
}

/**
 * Reads the log from where it was left, an hour at a time. Each hour is saved
 * together with how far the log is read, so an hour is counted once also when
 * this stops half way or two servers do it at once. Null without a log.
 */
export async function countCdnCalls(
  now = new Date(),
  log: CdnLog | null = bunnyLog(),
): Promise<{ hours: number; readUntil: Date } | null> {
  if (!log) return null
  const end = now.getTime() - LATE_MS
  // The first time: the hour that has just been, which Studio has counted too.
  await db
    .insert(cdnLogRead)
    .values({ log: log.id, readUntil: new Date(end - HOUR_MS) })
    .onConflictDoNothing()
  const [last] = await db.select().from(cdnLogRead).where(eq(cdnLogRead.log, log.id))
  let saved = last!.readUntil.getTime()
  let hours = 0
  while (saved < end) {
    const from = Math.max(saved, now.getTime() - LOG_KEPT_MS)
    if (from > saved) {
      console.warn(
        `[cdn-counts] the log was last read ${last!.readUntil.toISOString()} and is not kept that long: calls are missing`,
      )
    }
    const to = Math.min(from + HOUR_MS, end)
    const sums = new CdnSums()
    await log.read(new Date(from), new Date(to), sums.add)
    const mine = await db.transaction(async (tx) => {
      const [at] = await tx
        .select()
        .from(cdnLogRead)
        .where(eq(cdnLogRead.log, log.id))
        .for('update')
      // Another server has saved this hour.
      if (at?.readUntil.getTime() !== saved) return false
      await addToSaved(tx, await sums.rows(tx))
      await tx
        .update(cdnLogRead)
        .set({ readUntil: new Date(to) })
        .where(eq(cdnLogRead.log, log.id))
      return true
    })
    if (!mine) break
    saved = to
    hours += 1
  }
  return { hours, readUntil: new Date(saved) }
}

export interface CountingSource {
  /** There is a CDN in front, as far as Studio knows. */
  cdn: boolean
  /** The calls the CDN answered are counted until then; null when they are not counted. */
  cdnReadUntil: string | null
}

/** What the sums hold, for the one who reads them. */
export async function countingSource(): Promise<CountingSource> {
  const log = bunnyLog()
  const [read] = log ? await db.select().from(cdnLogRead).where(eq(cdnLogRead.log, log.id)) : []
  return { cdn: hasCdn() || log !== null, cdnReadUntil: read?.readUntil.toISOString() ?? null }
}
