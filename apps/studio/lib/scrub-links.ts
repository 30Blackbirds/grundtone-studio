const SECRET_KEY = /^(?:.*\.)?(?:token|email)$/i
const SECRET_PARAM = /([#?&](?:token|email)=)[^&#\s"'<>]*/gi
// The page of an invitation is its secret, also inside another page's query.
const INVITATION = /(invitations(?:\/|%2F)(?:project(?:\/|%2F))?)[\w-]+/gi

/**
 * Takes one-time links, invitations and e-mail addresses out of the addresses in an error
 * report or a trace, before it leaves the browser. Changes `value` in place
 * where it can, and returns it.
 */
export function scrubLinks<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value === 'string')
    return value.replace(SECRET_PARAM, '$1[removed]').replace(INVITATION, '$1[removed]') as T
  if (typeof value !== 'object' || value === null || seen.has(value)) return value
  const proto: unknown = Object.getPrototypeOf(value)
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return value
  seen.add(value)
  const entries = value as Record<string, unknown>
  for (const key of Object.keys(entries)) {
    // Traces carry each query parameter as an attribute of its own.
    entries[key] =
      SECRET_KEY.test(key) && typeof entries[key] === 'string'
        ? '[removed]'
        : scrubLinks(entries[key], seen)
  }
  return value
}
