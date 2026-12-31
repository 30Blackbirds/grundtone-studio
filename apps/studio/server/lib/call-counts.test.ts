import { Agent, createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp, createError, defineEventHandler, toNodeListener, type H3Event } from 'h3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallSum, KeyLoad } from './call-counts'

// Over real connections, because status and bytes are read from them. What is
// saved is call-counts.pg.test.ts; here only what is handed to the database.
const written: CallSum[][] = []
let fails: Error | null = null
let slow: Promise<void> | null = null
vi.mock('~~/server/db', () => ({
  db: {
    transaction: async (run: (tx: unknown) => Promise<void>) => {
      await slow
      if (fails) throw fails
      await run({
        select: () => ({
          from: () => ({ where: () => ({ for: async () => [{ id: 'a' }, { id: 'b' }] }) }),
        }),
        insert: () => ({
          values: (rows: CallSum[]) => {
            written.push(structuredClone(rows))
            return { onConflictDoUpdate: async () => {} }
          },
        }),
      })
    },
  },
}))

const { countCall, countLoad, isRefusal, kindOfFile, saveCallCounts, utcDay } =
  await import('./call-counts')

let server: Server
let base: number
let handle: (event: H3Event) => unknown
const agent = new Agent({ keepAlive: true, maxSockets: 1 })

beforeAll(async () => {
  const app = createApp().use(defineEventHandler((event) => handle(event)))
  server = createServer(toNodeListener(app)).listen(0, '127.0.0.1')
  await new Promise((done) => server.once('listening', done))
  base = (server.address() as AddressInfo).port
})
afterAll(() => {
  agent.destroy()
  server.closeAllConnections()
  server.close()
})
beforeEach(() => {
  written.length = 0
  fails = null
  slow = null
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(async () => {
  vi.useRealTimers()
  fails = null
  await saveCallCounts()
  vi.restoreAllMocks()
})

/** One call; answers with what the client got over the wire, headers included. */
const call = () =>
  new Promise<{ status: number; bytes: number }>((done, failed) => {
    const req = request({ port: base, host: '127.0.0.1', agent }, (res) => {
      const { socket } = res
      res.resume()
      // One turn later, so the server has seen its own answer end.
      res.on('end', () =>
        setTimeout(() => done({ status: res.statusCode!, bytes: socket.bytesRead }), 5),
      )
    })
    req.on('error', failed)
    req.end()
  })
const saved = async () => {
  await saveCallCounts()
  return written.flat()
}

describe('counting a call', () => {
  it('counts one answered call with the bytes that were sent', async () => {
    handle = (event) => {
      countCall(event, 'a', 'theme')
      return 'x'.repeat(5000)
    }
    const got = await call()
    expect(await saved()).toEqual([
      {
        keyId: 'a',
        day: utcDay(new Date()),
        kind: 'theme',
        source: 'studio',
        calls: 1,
        refused: 0,
        bytes: got.bytes,
      },
    ])
    expect(got.bytes).toBeGreaterThan(5000)
  })

  it('counts each call on a connection that is used again only once', async () => {
    handle = (event) => {
      countCall(event, 'a', 'theme')
      return 'x'.repeat(5000)
    }
    await call()
    await call()
    await call()
    const [row] = await saved()
    expect(row!.calls).toBe(3)
    expect(row!.bytes).toBeGreaterThan(15_000)
    expect(row!.bytes).toBeLessThan(18_000)
  })

  it.each([
    [402, 1],
    [403, 1],
    [410, 1],
    [429, 1],
    [404, 0],
    [500, 0],
    [304, 0],
  ])('a call answered %i counts as a call, and %i as refused', async (statusCode, refused) => {
    handle = (event) => {
      countCall(event, 'a', 'theme')
      if (statusCode === 304) {
        event.node.res.statusCode = 304
        return ''
      }
      throw createError({ statusCode })
    }
    expect((await call()).status).toBe(statusCode)
    expect(await saved()).toMatchObject([{ calls: 1, refused }])
    expect(isRefusal(statusCode)).toBe(refused === 1)
  })

  it('adds up refused calls and calls that were let in', async () => {
    for (const statusCode of [429, 200, 429]) {
      handle = (event) => {
        countCall(event, 'a', 'theme')
        if (statusCode === 429) throw createError({ statusCode })
        return 'ok'
      }
      await call()
    }
    expect(await saved()).toMatchObject([{ calls: 3, refused: 2 }])
  })

  it('counts a call that the visitor breaks off', async () => {
    const closed = new Promise<void>((done) => {
      handle = (event) => {
        countCall(event, 'a', 'theme')
        event.node.res.once('close', done)
        event.node.res.write('half')
        return new Promise(() => {})
      }
    })
    const req = request({ port: base, host: '127.0.0.1' }, (res) => {
      res.on('error', () => {})
      req.destroy()
    })
    req.end()
    await closed
    expect(await saved()).toMatchObject([{ calls: 1 }])
  })

  it('counts a call whose visitor left while the key was looked up', async () => {
    const done = new Promise<void>((resolve) => {
      handle = async (event) => {
        await new Promise((left) => {
          event.node.res.once('close', left)
          req.destroy()
        })
        countCall(event, 'a', 'theme')
        resolve()
        return 'ok'
      }
    })
    const req = request({ port: base, host: '127.0.0.1' })
    req.on('error', () => {})
    req.end()
    await done
    expect(await saved()).toMatchObject([{ calls: 1, bytes: 0 }])
  })

  it('keeps keys and kinds apart', async () => {
    const calls = [
      ['b', 'font'],
      ['a', 'theme'],
      ['b', 'image'],
      ['b', 'font'],
    ] as const
    for (const [key, kind] of calls) {
      handle = (event) => {
        countCall(event, key, kind)
        return 'ok'
      }
      await call()
    }
    expect((await saved()).map((r) => [r.keyId, r.kind, r.calls])).toEqual([
      ['a', 'theme', 1],
      ['b', 'font', 2],
      ['b', 'image', 1],
    ])
  })

  it('a call belongs to the day it was answered, in UTC', async () => {
    handle = (event) => {
      countCall(event, 'a', 'theme')
      return 'ok'
    }
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:30:00+01:00') })
    await call()
    vi.setSystemTime(new Date('2027-01-01T01:30:00+01:00'))
    await call()
    expect((await saved()).map((r) => r.day)).toEqual(['2026-12-31', '2027-01-01'])
  })

  it('🔴 the answer is sent also when the call cannot be counted', async () => {
    handle = (event) => {
      countCall({ node: {} } as H3Event, 'a', 'theme')
      void event
      return 'ok'
    }
    expect((await call()).status).toBe(200)
    expect(await saved()).toEqual([])
  })
})

describe('saving what is counted', () => {
  beforeEach(() => {
    handle = (event) => {
      countCall(event, 'a', 'theme')
      return 'ok'
    }
  })

  it('saves nothing twice, and does not ask the database when there is nothing', async () => {
    await call()
    await saveCallCounts()
    await saveCallCounts()
    expect(written).toHaveLength(1)
  })

  it('🔴 keeps the calls when they cannot be saved, and saves them next time with the new ones', async () => {
    await call()
    fails = Object.assign(new Error('Failed query: params: secret'), { cause: new Error('down') })
    await expect(saveCallCounts()).resolves.toBeUndefined()
    expect(written).toEqual([])
    expect(vi.mocked(console.warn).mock.calls.flat().join()).toContain('down')
    expect(vi.mocked(console.warn).mock.calls.flat().join()).not.toContain('secret')
    fails = null
    await call()
    expect(await saved()).toMatchObject([{ calls: 2 }])
  })

  it('a save at a stop waits for the one that is on its way', async () => {
    await call()
    let go = () => {}
    slow = new Promise((done) => (go = done))
    void saveCallCounts()
    await Promise.resolve()
    let stopped = false
    const last = saveCallCounts().then(() => (stopped = true))
    await new Promise((done) => setTimeout(done, 10))
    expect(stopped).toBe(false)
    go()
    await last
    expect(written.flat()).toMatchObject([{ calls: 1 }])
  })
})

describe('how close a key is to its limit', () => {
  const answer = (ok: boolean, remaining: number) => ({ ok, remaining, resetAt: 0 })
  const loads = async () => (await saved()) as unknown as KeyLoad[]

  it('keeps the most in a minute and adds up what is turned away, for each key', async () => {
    countLoad('a', 600, answer(true, 599))
    countLoad('a', 600, answer(true, 0))
    countLoad('a', 600, answer(false, 0))
    countLoad('a', 600, answer(false, 0))
    countLoad('a', 600, answer(true, 400))
    countLoad('b', 10, answer(true, 7))
    const day = utcDay(new Date())
    expect(await loads()).toEqual([
      { keyId: 'a', day, busiest: 600, limited: 2 },
      { keyId: 'b', day, busiest: 3, limited: 0 },
    ])
    expect(await loads()).toHaveLength(2)
  })

  it('🔴 is kept too when it cannot be saved', async () => {
    countLoad('a', 600, answer(false, 0))
    fails = new Error('down')
    await saveCallCounts()
    fails = null
    countLoad('a', 600, answer(false, 0))
    expect(await loads()).toMatchObject([{ busiest: 600, limited: 2 }])
  })
})

it('knows the kinds of file on the public address', () => {
  expect(
    ['tokens.css', 'tokens.json', 'logo.svg', 'favicon.png', 'fonts/basalt-0123.woff2'].map(
      kindOfFile,
    ),
  ).toEqual(['theme', 'theme', 'image', 'image', 'font'])
})
