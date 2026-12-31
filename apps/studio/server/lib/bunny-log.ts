import { z } from 'zod'

// The log of a Bunny.net pull zone, which has every call the CDN answered. Its
// statistics cannot be split by address, so this is the only way to see a key.
// https://bunny.net/docs/cdn-logging (v2)
//
// Needs BUNNY_PULL_ZONE_ID next to BUNNY_PURGE_API_KEY, and logging switched on
// for the zone. A line in the log also has an address and a browser: only the
// four fields below are read, and none of them is about the visitor.

const LOG = 'https://logging.bunnycdn.com/v2/pullzones'
const PAGE = 10_000
/** Bunny takes 30 requests in 10 seconds for a zone, and two servers may read at once. */
const PAUSE_MS = 700

/**
 * Answered by the CDN without asking Studio. For any other status it asked, and
 * Studio has counted the call. That goes for STALE too: the visitor gets the old
 * file, but the same call makes the CDN ask for the new one.
 */
const ANSWERED_BY_CDN = 'HIT,UPDATING'

/** Bunny keeps its log for three days; an hour less, so the oldest is not gone while it is read. */
export const LOG_KEPT_MS = 71 * 60 * 60 * 1000

const page = z.object({
  data: z.array(
    z.object({
      timestamp: z.iso.datetime(),
      statusCode: z.number().int(),
      bytesSent: z.number().int().nonnegative(),
      path: z.string(),
    }),
  ),
  pagination: z.object({ hasMore: z.boolean() }),
})
export type CdnCall = z.infer<typeof page>['data'][number]

export interface CdnLog {
  /** Names the log, so that another one is read from its own start. */
  id: string
  /** Every call to a public address that the CDN answered itself, from `from` until `to`. */
  read(from: Date, to: Date, each: (call: CdnCall) => void): Promise<void>
}

/** Null when Studio has no log to read. */
export function bunnyLog(): CdnLog | null {
  const accessKey = process.env.BUNNY_PURGE_API_KEY
  const zone = process.env.BUNNY_PULL_ZONE_ID
  if (!accessKey || !zone) return null
  return {
    id: `bunny/${zone}`,
    async read(from, to, each) {
      for (let offset = 0; ;) {
        const query = new URLSearchParams({
          from: from.toISOString(),
          to: to.toISOString(),
          cacheStatus: ANSWERED_BY_CDN,
          urlContains: '/k/',
          order: 'asc',
          limit: String(PAGE),
          offset: String(offset),
        })
        const res = await fetch(`${LOG}/${encodeURIComponent(zone)}/logs?${query}`, {
          headers: { AccessKey: accessKey },
          signal: AbortSignal.timeout(60_000),
        })
        // The status only: what is sent back could repeat the address, which has a key in it.
        if (!res.ok) {
          await res.body?.cancel()
          throw new Error(
            res.status === 404
              ? 'Bunny answered 404: is logging switched on for the pull zone?'
              : `Bunny answered ${res.status}`,
          )
        }
        const parsed = page.safeParse(await res.json().catch(() => null))
        if (!parsed.success) throw new Error('Bunny sent a log that Studio cannot read')
        const { data, pagination } = parsed.data
        data.forEach(each)
        await new Promise((next) => setTimeout(next, PAUSE_MS))
        if (!pagination.hasMore) return
        // Asking for the same page for ever would also stop every later run.
        if (data.length === 0) throw new Error('Bunny sent an empty page and says there is more')
        offset += data.length
      }
    },
  }
}
