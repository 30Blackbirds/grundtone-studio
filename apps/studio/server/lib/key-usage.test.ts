import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('drizzle-orm', () => ({
  eq: (col: unknown, val: unknown) => ({ op: 'eq', col, val }),
}))

const updates: { values: unknown; where: unknown }[] = []
let updateRejects = false

vi.mock('~~/server/db', () => ({
  db: {
    update: () => ({
      set: (values: unknown) => ({
        where: (where: unknown) => {
          updates.push({ values, where })
          return updateRejects
            ? Promise.reject(
                new Error('Failed query, with its values', {
                  cause: new Error('connection terminated'),
                }),
              )
            : Promise.resolve()
        },
      }),
    }),
  },
}))

vi.mock('~~/server/db/schema', () => ({ apiKey: { keyHash: 'keyHash' } }))

const {
  callingDomain,
  recordKeyUse,
  recordTestKeyUse,
  shouldRecordUse,
  TEST_KEY_DELAY_MS,
  THROTTLE_MS,
} = await import('./key-usage')

beforeEach(() => {
  updates.length = 0
  updateRejects = false
})

describe('shouldRecordUse', () => {
  it('records a key this process has not seen', () => {
    expect(shouldRecordUse(undefined, 1_000)).toBe(true)
  })

  it('does not record again inside the window', () => {
    expect(shouldRecordUse(1_000, 1_000 + THROTTLE_MS - 1)).toBe(false)
  })

  it('records again at the window edge, not only past it', () => {
    // The boundary is where an off-by-one hides: `>` instead of `>=` would
    // stretch every window by one tick forever, which no other cell would see.
    expect(shouldRecordUse(1_000, 1_000 + THROTTLE_MS)).toBe(true)
  })
})

describe('recordKeyUse', () => {
  it('writes the timestamp for a key it has not seen', () => {
    recordKeyUse('hash-a', 5_000)
    expect(updates).toHaveLength(1)
    expect((updates[0]!.values as { lastUsedAt: Date }).lastUsedAt).toEqual(new Date(5_000))
  })

  it('🔴 writes once per key per window, however many requests arrive', () => {
    // The whole point of the throttle: this runs on the CDN hot path, where a
    // write per request would put an UPDATE in front of every asset.
    for (let i = 0; i < 500; i++) recordKeyUse('hash-b', 10_000 + i)
    expect(updates).toHaveLength(1)
  })

  it('writes again once the window has passed', () => {
    recordKeyUse('hash-c', 0)
    recordKeyUse('hash-c', THROTTLE_MS)
    expect(updates).toHaveLength(2)
  })

  it('throttles per key, not globally', () => {
    // The discriminating case: a single shared timestamp would silence every
    // other key for an hour after the first one was written, and the column
    // would go back to lying — for a different set of rows.
    recordKeyUse('hash-d', 0)
    recordKeyUse('hash-e', 1)
    expect(updates).toHaveLength(2)
  })

  it('marks the key before awaiting, so concurrent requests write once', () => {
    // Both calls happen before any promise resolves — the same interleaving two
    // in-flight CDN requests produce.
    recordKeyUse('hash-f', 0)
    recordKeyUse('hash-f', 1)
    expect(updates).toHaveLength(1)
  })

  it('🔴 never throws when the database rejects, and never returns a promise', async () => {
    // A usage signal must not turn a working CDN response into a 500. The
    // rejection is provoked, not assumed absent.
    updateRejects = true
    expect(() => recordKeyUse('hash-g', 0)).not.toThrow()
    expect(recordKeyUse('hash-h', 0)).toBeUndefined()
    // Let the rejected promise settle; an unhandled rejection would fail the run.
    await new Promise((r) => setTimeout(r, 0))
    expect(updates).toHaveLength(2)
  })

  it('targets the key by its hash, never by plaintext', () => {
    recordKeyUse('hash-i', 0)
    expect(updates[0]!.where).toEqual({ op: 'eq', col: 'keyHash', val: 'hash-i' })
  })
})

describe('recordTestKeyUse', () => {
  beforeEach(() => vi.useFakeTimers({ now: 50_000 }))
  afterEach(() => vi.useRealTimers())
  const last = () => updates.at(-1)!.values

  it('writes the latest of many calls, once, a second later', () => {
    for (let i = 0; i < 100; i++) recordTestKeyUse('hash-t', { domain: 'acme.com', refused: false })
    vi.setSystemTime(50_400)
    recordTestKeyUse('hash-t', { domain: 'acme.dk', refused: true })
    expect(updates).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(1)

    vi.advanceTimersByTime(TEST_KEY_DELAY_MS)
    expect(updates).toHaveLength(1)
    expect(last()).toEqual({
      lastUsedAt: new Date(50_400),
      lastDomain: 'acme.dk',
      lastRefused: true,
    })
  })

  it('writes again for the next call, and each key for itself', () => {
    recordTestKeyUse('hash-u', { domain: null, refused: false })
    recordTestKeyUse('hash-v', { domain: null, refused: false })
    vi.advanceTimersByTime(TEST_KEY_DELAY_MS)
    expect(updates).toHaveLength(2)
    recordTestKeyUse('hash-u', { domain: 'acme.com', refused: false })
    vi.advanceTimersByTime(TEST_KEY_DELAY_MS)
    expect(updates).toHaveLength(3)
  })

  it('a failed write is in the log, without the key, and is not thrown', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    updateRejects = true
    recordTestKeyUse('hash-w', { domain: null, refused: false })
    await vi.advanceTimersByTimeAsync(TEST_KEY_DELAY_MS)
    expect(warn).toHaveBeenCalledWith('[key-usage] last use not saved: connection terminated')
    warn.mockRestore()
  })
})

describe('callingDomain', () => {
  it.each([
    ['https://shop.acme.com', undefined, 'shop.acme.com'],
    ['http://localhost:5173', 'https://acme.dk/x', 'localhost:5173'],
    [undefined, 'https://acme.com/basket?email=a@b.dk', 'acme.com'],
    // A page in a sandbox, or one opened from a file.
    ['null', undefined, null],
    ['null', 'https://acme.com/', 'acme.com'],
    ['file://', undefined, null],
    [undefined, 'not an address', null],
    [`https://${'a'.repeat(300)}.com`, undefined, null],
    [undefined, undefined, null],
  ])('origin %s and referer %s give %s', (origin, referer, domain) => {
    expect(callingDomain(origin, referer)).toBe(domain)
  })
})
