import { and, eq, isNull } from 'drizzle-orm'
import { db } from '../db'
import { apiKey } from '../db/schema'
import { recordCdnPurgeFailed } from './metrics'

// Bunny.net's pull-zone cache sits in front of `/k/<plaintext-key>/<file>`.
// Publish overwrites the `current.*` pointer blobs in object storage, but
// the CDN won't notice until each cached URL's TTL expires (we set
// max-age=60 to keep that window short, but it's still 60s of staleness).
//
// On publish + activate we therefore call Bunny's purge API for every
// non-revoked API key of the project, and for the one key when it is stopped.
// Call it through lib/served.ts, which clears Studio's own copy first. Bunny accepts wildcards in the purge
// URL, so one call per key handles both tokens.json and tokens.css.
//
// Required env (production):
//   BUNNY_PURGE_API_KEY  — account-level Account API key from Bunny dashboard
//                          (Account Settings → API). Not a storage-zone
//                          password — nothing here uploads to Bunny Storage.
//   NUXT_PUBLIC_CDN_BASE — the CDN host (e.g. https://cdn.grundtone.com).
//
// If either is unset the function logs a single line and exits — that's the
// dev path where we don't have a real CDN to purge. Production deploys must
// set both or publishes silently leave the CDN stale.

const PURGE_ENDPOINT = 'https://api.bunny.net/purge'
/** A person can be waiting for the answer. */
const ANSWER_WITHIN_MS = 10_000

interface BunnyPurgeOptions {
  // Override the apiKey lookup — passing a list short-circuits the DB query
  // and is used for a stopped key, which the query leaves out.
  keyPrefixes?: string[]
}

function cdn() {
  const apiToken = process.env.BUNNY_PURGE_API_KEY
  const base = process.env.NUXT_PUBLIC_CDN_BASE?.replace(/\/$/, '')
  return apiToken && base ? { apiToken, base } : null
}

/** Whether there is a CDN in front of Studio that it can clear. */
export const hasCdn = () => cdn() !== null

/**
 * Clears what the CDN keeps for these keys. False when it did not for one of
 * them; true also when there is no CDN to clear. Never throws.
 *
 * Bunny does not get the whole key (we only store the prefix). The prefix is
 * enough: /k/{prefix}* matches every cached URL for that key. `async=true`
 * returns at once and lets Bunny process the purge in the background.
 */
export async function purgeKeys(prefixes: string[]): Promise<boolean> {
  const to = cdn()
  if (!to) return true
  const cleared = await Promise.all(
    prefixes.map(async (prefix) => {
      const url = `${to.base}/k/${prefix}*`
      const target = `${PURGE_ENDPOINT}?url=${encodeURIComponent(url)}&async=true`
      try {
        const res = await fetch(target, {
          method: 'POST',
          headers: { AccessKey: to.apiToken },
          signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
        })
        if (res.ok) return true
        const body = await res.text().catch(() => '')
        console.warn(
          `[bunny] purge returned ${res.status} for ${url}${body ? `: ${body.slice(0, 200)}` : ''}`,
        )
      } catch (err) {
        console.warn(`[bunny] purge failed for ${url}: ${(err as Error)?.message ?? String(err)}`)
      }
      recordCdnPurgeFailed()
      return false
    }),
  )
  return cleared.every(Boolean)
}

/**
 * Purge Bunny.net's cache for every non-revoked API key on a project. Returns
 * the number of URLs purged. Truly fire-and-forget — wraps the whole body
 * (DB lookup included) in try/catch so any failure (DB blip, network, Bunny
 * 5xx) is logged but never propagates to the publish/activate handler.
 *
 * It awaits the fetch round-trips itself; lib/served.ts does not wait for it.
 */
export async function purgeProjectCdn(
  projectId: string,
  opts: BunnyPurgeOptions = {},
): Promise<number> {
  try {
    if (!cdn()) {
      console.info(
        `[bunny] purge skipped for project ${projectId} — BUNNY_PURGE_API_KEY or NUXT_PUBLIC_CDN_BASE unset (dev/test env)`,
      )
      return 0
    }

    let prefixes = opts.keyPrefixes
    if (!prefixes) {
      const rows = await db
        .select({ keyPrefix: apiKey.keyPrefix })
        .from(apiKey)
        .where(and(eq(apiKey.projectId, projectId), isNull(apiKey.revokedAt)))
      prefixes = rows.map((r) => r.keyPrefix)
    }

    if (prefixes.length === 0) {
      // No active keys means no customers can be fetching from /k/* yet — the
      // CDN has nothing to purge. Skip without logging noise.
      return 0
    }

    await purgeKeys(prefixes)
    return prefixes.length
  } catch (err) {
    recordCdnPurgeFailed()
    // DB lookup failure or any other unexpected throw — log and swallow so
    // a broken cache invalidation can't take down publish. The CDN converges
    // to the new tokens within max-age=60 anyway.
    console.warn(
      `[bunny] purge crashed for project ${projectId}: ${(err as Error)?.message ?? String(err)}`,
    )
    return 0
  }
}
