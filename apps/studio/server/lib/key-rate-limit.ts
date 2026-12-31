import { createError, setHeader, type H3Event } from 'h3'
import { countLoad } from './call-counts'
import { SlidingWindowRateLimiter } from './rate-limit'

// 60 s window, same as the CDN route, so `api_key.rateLimit` means the same
// thing for every kind of key.
const limiter = new SlidingWindowRateLimiter(60_000)

/**
 * Answer 429 when an accepted key is over its own limit. Called where the key is
 * resolved, not per endpoint: the limit is a property of the key, so it must
 * hold on every route the key can reach.
 */
export function enforceKeyRateLimit(
  event: H3Event,
  key: { id: string; keyHash: string; rateLimit: number },
): void {
  // Keyed on the HASH: the plaintext has no business outliving the lookup.
  const limit = limiter.check(key.keyHash, key.rateLimit)
  countLoad(key.id, key.rateLimit, limit)
  if (limit.ok) return
  setHeader(event, 'Retry-After', Math.ceil((limit.resetAt - Date.now()) / 1000))
  throw createError({
    statusCode: 429,
    statusMessage: 'Rate limit exceeded',
    data: { code: 'rate_limit_exceeded', limit: key.rateLimit },
  })
}
