import { inArray, lt, sql } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { db } from '~~/server/db'
import { apiKey, callCount } from '~~/server/db/schema'
import { FONT_FILE } from './asset-upload'

// How much each key is used: calls, refusals and bytes for a key, a day (UTC)
// and a kind of file. Only sums, never who called or from where.
//
// Counting must never slow or break a delivery, so a call is added up in memory
// after it is answered and written once a minute (server/plugins/call-counts.ts).
// A process that is killed loses its last minute, and so does one that is killed
// while it waits for slow visitors to finish. A connection to the database that
// breaks at the very end of a save can count that minute twice. Good enough to see
// how much an app uses, not to send a bill.

export const CALL_KINDS = ['theme', 'image', 'font', 'api'] as const
export type CallKind = (typeof CALL_KINDS)[number]

/** `studio`: answered here. `cdn`: answered by the CDN without asking here. */
export type CallSource = 'studio' | 'cdn'

export interface CallSum {
  keyId: string
  /** YYYY-MM-DD in UTC. */
  day: string
  kind: CallKind
  source: CallSource
  calls: number
  refused: number
  bytes: number
}

export const KEEP_MONTHS = 13

/** Rows in one statement: Postgres takes 65,535 values, and a row has seven. */
const ROWS_AT_ONCE = 1000

/** Turned away because of the plan, the site, a stop or the limit. A missing file is not a refusal. */
const REFUSED = new Set([402, 403, 410, 429])
export const isRefusal = (status: number) => REFUSED.has(status)

export const utcDay = (at: Date) => at.toISOString().slice(0, 10)

export const kindOfFile = (file: string): CallKind =>
  FONT_FILE.test(file) ? 'font' : file.startsWith('tokens.') ? 'theme' : 'image'

/** Sums by key, day, kind and source. */
export class CallSums {
  private readonly sums = new Map<string, CallSum>()

  add(call: CallSum): void {
    const id = `${call.keyId}/${call.day}/${call.kind}/${call.source}`
    const sum = this.sums.get(id)
    if (!sum) {
      this.sums.set(id, { ...call })
      return
    }
    sum.calls += call.calls
    sum.refused += call.refused
    sum.bytes += call.bytes
  }

  /** Always in the same order, so two processes that write at once cannot lock each other. */
  rows(): CallSum[] {
    return [...this.sums].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, sum]) => sum)
  }
}

let waiting = new CallSums()

/**
 * Counts this call when its answer has been sent. Called where a key is
 * accepted, before the limits, so a refused call is counted too.
 */
export function countCall(event: H3Event, keyId: string, kind: CallKind): void {
  try {
    const { req, res } = event.node
    const { socket } = req
    // A connection is used for many calls, one after the other.
    const before = socket.bytesWritten
    const add = () =>
      waiting.add({
        keyId,
        day: utcDay(new Date()),
        kind,
        source: 'studio',
        calls: 1,
        refused: isRefusal(res.statusCode) ? 1 : 0,
        bytes: Math.max(0, socket.bytesWritten - before),
      })
    // Left while the key was looked up: `close` has been, and does not come again.
    if (res.closed) add()
    else res.once('close', add)
  } catch (err) {
    console.warn(`[call-counts] call not counted: ${(err as Error)?.message ?? String(err)}`)
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Adds the sums to what is saved. Those of a key that is deleted are dropped. */
export async function addToSaved(tx: Tx, rows: CallSum[]): Promise<void> {
  if (rows.length === 0) return
  const kept = await tx
    .select({ id: apiKey.id })
    .from(apiKey)
    .where(inArray(apiKey.id, [...new Set(rows.map((row) => row.keyId))]))
    // Not deleted between here and the insert, which would then fail for every key.
    // One that is being deleted is passed over: waiting for it could stop the delete.
    .for('key share', { skipLocked: true })
  const ids = new Set(kept.map((key) => key.id))
  const values = rows.filter((row) => ids.has(row.keyId))
  if (values.length === 0) return
  await tx
    .insert(callCount)
    .values(values)
    .onConflictDoUpdate({
      target: [callCount.keyId, callCount.day, callCount.kind, callCount.source],
      set: {
        calls: sql`${callCount.calls} + excluded.calls`,
        refused: sql`${callCount.refused} + excluded.refused`,
        bytes: sql`${callCount.bytes} + excluded.bytes`,
      },
    })
}

async function writeWaiting(): Promise<void> {
  const rows = waiting.rows()
  waiting = new CallSums()
  for (let i = 0; i < rows.length; i += ROWS_AT_ONCE) {
    const some = rows.slice(i, i + ROWS_AT_ONCE)
    try {
      await db.transaction((tx) => addToSaved(tx, some))
    } catch (err) {
      for (const row of some) waiting.add(row)
      // The cause only: the outer message repeats the query with its values.
      const cause = (err as Error)?.cause ?? err
      console.warn(
        `[call-counts] not saved, tried again in a minute: ${(cause as Error)?.message ?? String(cause)}`,
      )
    }
  }
}

let writing: Promise<void> = Promise.resolve()

/** Writes what is counted. One at a time, so the last one at a stop waits for one on its way. */
export function saveCallCounts(): Promise<void> {
  writing = writing.then(writeWaiting)
  return writing
}

export async function deleteOldCallCounts(now = new Date()): Promise<number> {
  const deleted = await db
    .delete(callCount)
    .where(
      lt(
        callCount.day,
        sql`(${utcDay(now)}::date - make_interval(months => ${KEEP_MONTHS}::int))::date`,
      ),
    )
    .returning({ day: callCount.day })
  return deleted.length
}
