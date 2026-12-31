import { randomUUID } from 'node:crypto'
import { asc, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CdnCall, CdnLog } from './bunny-log'

// Against a REAL Postgres, because "once" is kept by its locks. The log is a
// stand-in that has calls at given times.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}
const organizationId = `cdn-${randomUUID()}`
const NOW = new Date('2026-12-31T12:10:00Z')
const at = (time: string) => new Date(`2026-12-31T${time}:00Z`)

describe.skipIf(!DATABASE_URL)('calls the CDN answered (real Postgres)', () => {
  let db: typeof import('~~/server/db').db
  let schema: typeof import('~~/server/db/schema')
  let lib: typeof import('./cdn-counts')
  let counts: typeof import('./call-counts')
  let key: string
  let keyId: string
  let calls: CdnCall[]
  let asked: [string, string][]
  let log: CdnLog
  const logs: string[] = []

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    lib = await import('./cdn-counts')
    counts = await import('./call-counts')
  })
  beforeEach(async () => {
    const { hashApiKey } = await import('./api-keys')
    const [project] = await db
      .insert(schema.project)
      .values({ organizationId, slug: randomUUID(), name: 'Basalt' })
      .returning()
    key = `pk_live_${randomUUID()}`
    const [row] = await db
      .insert(schema.apiKey)
      .values({
        projectId: project!.id,
        keyHash: hashApiKey(key),
        keyPrefix: 'pk_live_x',
        createdBy: 'u',
      })
      .returning()
    keyId = row!.id
    calls = []
    asked = []
    log = {
      id: `test/${randomUUID()}`,
      read: async (from, to, each) => {
        asked.push([from.toISOString(), to.toISOString()])
        for (const call of calls) {
          const time = new Date(call.timestamp)
          if (time >= from && time < to) each(call)
        }
      },
    }
    logs.push(log.id)
  })
  afterAll(async () => {
    await db.delete(schema.project).where(eq(schema.project.organizationId, organizationId))
    await db.delete(schema.cdnLogRead).where(inArray(schema.cdnLogRead.log, logs))
  })

  const call = (time: string, over: Partial<CdnCall> = {}): CdnCall => ({
    timestamp: at(time).toISOString(),
    statusCode: 200,
    bytesSent: 100,
    path: `/k/${key}/tokens.css`,
    ...over,
  })
  const readUntil = (time: Date) =>
    db.insert(schema.cdnLogRead).values({ log: log.id, readUntil: time })
  const saved = () =>
    db
      .select()
      .from(schema.callCount)
      .where(eq(schema.callCount.keyId, keyId))
      .orderBy(asc(schema.callCount.day), asc(schema.callCount.kind), asc(schema.callCount.source))

  it('the CDN answered 960 calls and Studio 40: together 1,000', async () => {
    await db.transaction((tx) =>
      counts.addToSaved(tx, [
        {
          keyId,
          day: '2026-12-31',
          kind: 'theme',
          source: 'studio',
          calls: 40,
          refused: 0,
          bytes: 1,
        },
      ]),
    )
    calls = Array.from({ length: 960 }, () => call('11:30'))
    await lib.countCdnCalls(NOW, log)
    expect((await saved()).map((r) => [r.source, r.calls, r.bytes])).toEqual([
      ['cdn', 960, 96_000],
      ['studio', 40, 1],
    ])
  })

  it('starts with the hour before, and leaves out the last ten minutes', async () => {
    calls = [call('10:59'), call('11:00'), call('11:59'), call('12:00'), call('12:05')]
    expect(await lib.countCdnCalls(NOW, log)).toEqual({ hours: 1, readUntil: at('12:00') })
    expect(asked).toEqual([[at('11:00').toISOString(), at('12:00').toISOString()]])
    expect(await saved()).toMatchObject([{ calls: 2 }])
  })

  it('goes on where it was left, an hour at a time, and counts nothing twice', async () => {
    await readUntil(at('09:30'))
    calls = [call('09:00'), call('09:30'), call('10:30'), call('11:59')]
    expect(await lib.countCdnCalls(NOW, log)).toEqual({ hours: 3, readUntil: at('12:00') })
    expect(asked.map(([from]) => from.slice(11, 16))).toEqual(['09:30', '10:30', '11:30'])
    await lib.countCdnCalls(NOW, log)
    expect(await saved()).toMatchObject([{ calls: 3 }])
  })

  it('🔴 keeps the hours that were read when the CDN stops answering, and takes the rest later', async () => {
    await readUntil(at('09:00'))
    calls = [call('09:10'), call('10:10'), call('11:10')]
    const whole = log.read
    log.read = async (from, to, each) => {
      await whole(from, to, each)
      if (from.getTime() === at('10:00').getTime()) throw new Error('Bunny answered 500')
    }
    await expect(lib.countCdnCalls(NOW, log)).rejects.toThrow('Bunny answered 500')
    expect(await saved()).toMatchObject([{ calls: 1 }])
    log.read = whole
    await lib.countCdnCalls(NOW, log)
    expect(await saved()).toMatchObject([{ calls: 3 }])
  })

  it('🔴 two servers that read the same hour count it once', async () => {
    calls = [call('11:10'), call('11:20')]
    let both = 0
    let go = () => {}
    const met = new Promise<void>((done) => (go = done))
    const whole = log.read
    log.read = async (from, to, each) => {
      await whole(from, to, each)
      if (++both === 2) go()
      await met
    }
    const done = await Promise.all([lib.countCdnCalls(NOW, log), lib.countCdnCalls(NOW, log)])
    expect(done.map((r) => r!.hours).sort()).toEqual([0, 1])
    expect(await saved()).toMatchObject([{ calls: 2 }])
  })

  it('says so when the log does not go back far enough', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await readUntil(new Date('2026-12-20T00:00:00Z'))
    await lib.countCdnCalls(NOW, log)
    expect(asked[0]![0]).toBe('2026-12-28T13:10:00.000Z')
    expect(asked).toHaveLength(71)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('counts by the day of the call, the kind and refusals, and only for keys Studio has', async () => {
    await readUntil(new Date('2026-12-30T23:30:00Z'))
    calls = [
      call('00:10', { timestamp: '2026-12-30T23:59:59.999Z' }),
      call('00:10', { timestamp: '2026-12-31T00:00:00.000Z' }),
      call('08:00', { path: `/k/${key}/fonts/basalt.woff2?v=2`, statusCode: 403 }),
      call('08:00', { path: `/k/${key}/tokens.css?v=2` }),
      call('08:00', { path: '/k/pk_live_nobody/tokens.css' }),
      call('08:00', { path: '/client/v1.js?from=/k/' }),
      call('08:00', { path: '/k/' }),
    ]
    await lib.countCdnCalls(NOW, log)
    expect((await saved()).map((r) => [r.day, r.kind, r.calls, r.refused])).toEqual([
      ['2026-12-30', 'theme', 1, 0],
      ['2026-12-31', 'font', 1, 1],
      ['2026-12-31', 'theme', 2, 0],
    ])
  })

  it('🔴 made-up keys, however many, do not keep the others from being counted', async () => {
    calls = Array.from({ length: 70_000 }, (_, i) =>
      call('11:30', { path: `/k/pk_live_${i}/tokens.css` }),
    )
    calls.push(call('11:30'))
    await lib.countCdnCalls(NOW, log)
    expect(await saved()).toMatchObject([{ calls: 1 }])
  })

  it('says until when the calls the CDN answered are counted', async () => {
    vi.stubEnv('BUNNY_PURGE_API_KEY', '')
    vi.stubEnv('BUNNY_PULL_ZONE_ID', '')
    expect(await lib.countingSource()).toEqual({ cdn: false, cdnReadUntil: null })
    vi.stubEnv('BUNNY_PURGE_API_KEY', 'x')
    vi.stubEnv('NUXT_PUBLIC_CDN_BASE', 'https://cdn.example.test')
    expect(await lib.countingSource()).toEqual({ cdn: true, cdnReadUntil: null })
    const zone = randomUUID()
    vi.stubEnv('BUNNY_PULL_ZONE_ID', zone)
    const readUntil = new Date('2026-12-31T10:00:00Z')
    const log = `bunny/${zone}`
    await db.insert(schema.cdnLogRead).values({ log, readUntil })
    expect(await lib.countingSource()).toEqual({
      cdn: true,
      cdnReadUntil: '2026-12-31T10:00:00.000Z',
    })
    await db.delete(schema.cdnLogRead).where(eq(schema.cdnLogRead.log, log))
    vi.unstubAllEnvs()
  })

  it('does nothing without a log', async () => {
    expect(await lib.countCdnCalls(NOW, null)).toBeNull()
  })
})
