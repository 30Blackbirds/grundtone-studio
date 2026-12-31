import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bunnyLog, type CdnCall } from './bunny-log'

// Bunny is stood in for by what its documentation says it answers. Not measured
// here: that a real pull zone answers like that.
const line = (n: number) => ({
  timestamp: '2026-12-31T20:00:00.265Z',
  pullZoneId: 7,
  requestId: String(n),
  cacheStatus: 'HIT',
  statusCode: 200,
  bytesSent: n,
  remoteIp: '192.0.2.0',
  userAgent: 'Mozilla/5.0',
  referer: 'https://basalt.example/secret-page',
  host: 'cdn.example',
  path: '/k/pk_live_basalt/tokens.css',
  url: 'https://cdn.example/k/pk_live_basalt/tokens.css',
})
const answer = (data: unknown, hasMore = false) =>
  Response.json({ data, pagination: { offset: 0, limit: 10_000, returned: 1, hasMore }, query: {} })

const fetchMock = vi.fn<typeof fetch>()
const from = new Date('2026-12-31T19:00:00Z')
const to = new Date('2026-12-31T20:00:00Z')
const read = async () => {
  const calls: CdnCall[] = []
  const reading = bunnyLog()!.read(from, to, (call) => calls.push(call))
  const settled = reading.then(
    () => null,
    (err: Error) => err,
  )
  await vi.runAllTimersAsync()
  const err = await settled
  if (err) throw err
  return calls
}

beforeEach(() => {
  vi.useFakeTimers()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('BUNNY_PURGE_API_KEY', 'account-key')
  vi.stubEnv('BUNNY_PULL_ZONE_ID', '7')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('the log of a pull zone', () => {
  it.each(['BUNNY_PURGE_API_KEY', 'BUNNY_PULL_ZONE_ID'])('is off without %s', (name) => {
    vi.stubEnv(name, '')
    expect(bunnyLog()).toBeNull()
  })

  it('asks only for what the CDN answered itself, in the given time', async () => {
    fetchMock.mockResolvedValueOnce(answer([]))
    await read()
    const [url, init] = fetchMock.mock.calls[0]!
    const { origin, pathname, searchParams } = new URL(String(url))
    expect(origin + pathname).toBe('https://logging.bunnycdn.com/v2/pullzones/7/logs')
    expect(Object.fromEntries(searchParams)).toEqual({
      from: '2026-12-31T19:00:00.000Z',
      to: '2026-12-31T20:00:00.000Z',
      cacheStatus: 'HIT,UPDATING',
      urlContains: '/k/',
      order: 'asc',
      limit: '10000',
      offset: '0',
    })
    expect(init!.headers).toEqual({ AccessKey: 'account-key' })
  })

  it('reads every page, and no faster than Bunny allows', async () => {
    const at: number[] = []
    const pages = [answer([line(1), line(2)], true), answer([line(3)], true), answer([line(4)])]
    fetchMock.mockImplementation(async () => {
      at.push(Date.now())
      return pages.shift()!
    })
    expect((await read()).map((call) => call.bytesSent)).toEqual([1, 2, 3, 4])
    expect(
      fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('offset')),
    ).toEqual(['0', '2', '3'])
    // 30 requests in 10 seconds, shared by two servers.
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(667)
  })

  it('stops when Bunny says there is more and sends nothing', async () => {
    fetchMock.mockImplementation(async () => answer([], true))
    await expect(read()).rejects.toThrow('empty page')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('🔴 passes on nothing about the visitor', async () => {
    fetchMock.mockResolvedValueOnce(answer([line(1)]))
    expect(await read()).toEqual([
      {
        timestamp: '2026-12-31T20:00:00.265Z',
        statusCode: 200,
        bytesSent: 1,
        path: '/k/pk_live_basalt/tokens.css',
      },
    ])
  })

  it('says that logging may be off, and never repeats what Bunny sent', async () => {
    fetchMock.mockResolvedValueOnce(new Response('pk_live_basalt', { status: 404 }))
    await expect(read()).rejects.toThrow(/^Bunny answered 404: is logging switched on/)
    fetchMock.mockResolvedValueOnce(new Response('pk_live_basalt', { status: 500 }))
    await expect(read()).rejects.toThrow(/^Bunny answered 500$/)
    fetchMock.mockResolvedValueOnce(answer([{ path: '/k/pk_live_basalt/tokens.css' }]))
    await expect(read()).rejects.toThrow(/^Bunny sent a log that Studio cannot read$/)
  })
})
