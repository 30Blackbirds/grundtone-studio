import { purgeProjectCdn } from './bunny'
import { TTLCache } from './ttl-cache'

// What Studio itself remembers for `/k/{key}/{file}`, and how it is forgotten.
// The CDN asks Studio when it has nothing, so Studio must forget FIRST: cleared
// the other way round, the CDN would fetch the old file again from here.
// One process, like TTLCache; with more of them the others wait for the times below.

export interface ServedKey {
  id: string
  projectId: string
  organizationId: string
  allowedOrigins: string[]
  rateLimit: number
  /** A test key: answered from the draft, and never remembered. */
  showsDraft: boolean
}

export interface ServedFile {
  body: string | Buffer
  etag: string
}

const keys = new TTLCache<string, ServedKey>(5000, 30_000)
const files = new TTLCache<string, ServedFile>(5000, 60_000)

/** Reads on their way; `stale` when what they read has been cleared since. */
const reading = new Set<{ id: string; stale: boolean }>()

/**
 * The remembered value, or a fresh one. A read that was on its way while its
 * value was cleared may have seen the old state, so it is done again: kept, it
 * would put the old file back, and answered, the CDN would keep it.
 */
async function remember<V>(
  cache: TTLCache<string, V>,
  id: string,
  read: () => Promise<V | null>,
): Promise<V | null> {
  const known = cache.get(id)
  if (known) return known
  for (;;) {
    const mine = { id, stale: false }
    reading.add(mine)
    try {
      const value = await read()
      if (mine.stale) continue
      if (value) cache.set(id, value)
      return value
    } finally {
      reading.delete(mine)
    }
  }
}

function forget<V>(cache: TTLCache<string, V>, matches: (id: string) => boolean): void {
  cache.deleteWhere(matches)
  for (const read of reading) if (matches(read.id)) read.stale = true
}

export const servedKey = (keyHash: string, read: () => Promise<ServedKey | null>) =>
  remember(keys, keyHash, read)

export const servedFile = (
  projectId: string,
  file: string,
  read: () => Promise<ServedFile | null>,
) => remember(files, `${projectId}/${file}`, read)

// Nobody waits for the CDN, so nobody else would catch it: a rejection here
// would end the process.
function purge(projectId: string, keyPrefixes?: string[]): void {
  purgeProjectCdn(projectId, { keyPrefixes }).catch((err) =>
    console.warn(`[served] CDN purge crashed: ${(err as Error)?.message ?? String(err)}`),
  )
}

/** After the live files of a brand have changed. Does not wait for the CDN. */
export function clearBrand(projectId: string): void {
  forget(files, (id) => id.startsWith(`${projectId}/`))
  purge(projectId)
}

/** After a brand is deleted. The CDN is cleared by clean-up-brand.ts, which tries again. */
export function forgetBrand(projectId: string, keyHashes: string[]): void {
  forget(keys, (id) => keyHashes.includes(id))
  forget(files, (id) => id.startsWith(`${projectId}/`))
}

/** After a key is stopped or changed: it counts from the next request that reaches Studio. */
export function clearKey(projectId: string, key: { keyHash: string; keyPrefix: string }): void {
  forget(keys, (id) => id === key.keyHash)
  purge(projectId, [key.keyPrefix])
}
