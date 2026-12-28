import { createError, isError, setHeader, type H3Event } from 'h3'
import type { RateLimitResult } from '../rate-limit'

export function refuse(statusCode: number, code: string, statusMessage: string): never {
  throw createError({ statusCode, statusMessage, data: { code } })
}

export function assertAllowed(event: H3Event, limit: RateLimitResult): void {
  if (limit.ok) return
  setHeader(event, 'Retry-After', Math.ceil((limit.resetAt - Date.now()) / 1000))
  refuse(429, 'too_many_attempts', 'Too many attempts')
}

/** A failed query carries its values, here a person's address: only the reason is logged. */
export function failureReason(err: unknown): string {
  const { cause, name } = err as { cause?: { code?: string }; name?: string }
  return cause?.code ?? name ?? 'unknown error'
}

/** Runs an account request; anything unexpected becomes a 503 without details. */
export async function guarded<T>(what: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (err) {
    if (isError(err)) throw err
    console.error(`[own-accounts] ${what} failed:`, failureReason(err))
    refuse(503, 'unavailable', 'Sign-in does not work right now')
  }
}
