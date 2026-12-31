import { inArray, lt, sql } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { db } from '~~/server/db'
import { apiKey, callCount, keyLoad } from '~~/server/db/schema'
import { FONT_FILE } from './asset-upload'
import type { RateLimitResult } from './rate-limit'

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

export interface KeyLoad {
  keyId: string
  /** YYYY-MM-DD in UTC. */
  day: string
  /** The most calls let through in any 60 seconds. With several servers: at one of them, as the limit is. */
  busiest: number
  /** Calls turned away because of the limit. */
  limited: number
}

class KeyLoads {
  private readonly loads = new Map<string, KeyLoad>()

  add(load: KeyLoad): void {
    const id = `${load.keyId}/${load.day}`
    const known = this.loads.get(id)
    if (!known) {
      this.loads.set(id, { ...load })
      return
    }
    known.busiest = Math.max(known.busiest, load.busiest)
    known.limited += load.limited
  }

  rows(): KeyLoad[] {
    return [...this.loads].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, load]) => load)
  }
}

let waiting = new CallSums()
let waitingLoads = new KeyLoads()

/** Notes how close a key is to its limit. Called with each answer of the limiter. */
export function countLoad(keyId: string, limit: number, result: RateLimitResult): void {
  waitingLoads.add({
    keyId,
    day: utcDay(new Date()),
    busiest: limit - result.remaining,
    limited: result.ok ? 0 : 1,
  })
}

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

/** The rows whose key is still there. */
async function ofKeptKeys<Row extends { keyId: string }>(tx: Tx, rows: Row[]): Promise<Row[]> {
  if (rows.length === 0) return []
  const kept = await tx
    .select({ id: apiKey.id })
    .from(apiKey)
    .where(inArray(apiKey.id, [...new Set(rows.map((row) => row.keyId))]))
    // Not deleted between here and the insert, which would then fail for every key.
    // One that is being deleted is passed over: waiting for it could stop the delete.
    .for('key share', { skipLocked: true })
  const ids = new Set(kept.map((key) => key.id))
  return rows.filter((row) => ids.has(row.keyId))
}

/** Adds the sums to what is saved. Those of a key that is deleted are dropped. */
export async function addToSaved(tx: Tx, rows: CallSum[]): Promise<void> {
  const values = await ofKeptKeys(tx, rows)
  for (let i = 0; i < values.length; i += ROWS_AT_ONCE) {
    await tx
      .insert(callCount)
      .values(values.slice(i, i + ROWS_AT_ONCE))
      .onConflictDoUpdate({
        target: [callCount.keyId, callCount.day, callCount.kind, callCount.source],
        set: {
          calls: sql`${callCount.calls} + excluded.calls`,
          refused: sql`${callCount.refused} + excluded.refused`,
          bytes: sql`${callCount.bytes} + excluded.bytes`,
        },
      })
  }
}

export async function addLoadsToSaved(tx: Tx, loads: KeyLoad[]): Promise<void> {
  const values = await ofKeptKeys(tx, loads)
  for (let i = 0; i < values.length; i += ROWS_AT_ONCE) {
    await tx
      .insert(keyLoad)
      .values(values.slice(i, i + ROWS_AT_ONCE))
      .onConflictDoUpdate({
        target: [keyLoad.keyId, keyLoad.day],
        set: {
          busiest: sql`greatest(${keyLoad.busiest}, excluded.busiest)`,
          limited: sql`${keyLoad.limited} + excluded.limited`,
        },
      })
  }
}

async function writeWaiting(): Promise<void> {
  const rows = waiting.rows()
  const loads = waitingLoads.rows()
  waiting = new CallSums()
  waitingLoads = new KeyLoads()
  if (rows.length === 0 && loads.length === 0) return
  try {
    await db.transaction(async (tx) => {
      await addToSaved(tx, rows)
      await addLoadsToSaved(tx, loads)
    })
  } catch (err) {
    for (const row of rows) waiting.add(row)
    for (const load of loads) waitingLoads.add(load)
    // The cause only: the outer message repeats the query with its values.
    const cause = (err as Error)?.cause ?? err
    console.warn(
      `[call-counts] not saved, tried again in a minute: ${(cause as Error)?.message ?? String(cause)}`,
    )
  }
}

let writing: Promise<void> = Promise.resolve()

/** Writes what is counted. One at a time, so the last one at a stop waits for one on its way. */
export function saveCallCounts(): Promise<void> {
  writing = writing.then(writeWaiting)
  return writing
}

export async function deleteOldCallCounts(now = new Date()): Promise<number> {
  const oldest = sql`(${utcDay(now)}::date - make_interval(months => ${KEEP_MONTHS}::int))::date`
  const calls = await db
    .delete(callCount)
    .where(lt(callCount.day, oldest))
    .returning({ day: callCount.day })
  const loads = await db
    .delete(keyLoad)
    .where(lt(keyLoad.day, oldest))
    .returning({ day: keyLoad.day })
  return calls.length + loads.length
}
