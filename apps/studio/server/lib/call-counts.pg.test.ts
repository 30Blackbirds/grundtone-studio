import { randomUUID } from 'node:crypto'
import { asc, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CallSum } from './call-counts'

// Against a REAL Postgres: adding up, dropping a deleted key and the 13 months
// are all decided by the database.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}
const organizationId = `cc-${randomUUID()}`

describe.skipIf(!DATABASE_URL)('counted calls are saved (real Postgres)', () => {
  let db: typeof import('~~/server/db').db
  let schema: typeof import('~~/server/db/schema')
  let lib: typeof import('./call-counts')
  let projectId: string
  let keys: string[]

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    lib = await import('./call-counts')
  })
  beforeEach(async () => {
    const [project] = await db
      .insert(schema.project)
      .values({ organizationId, slug: randomUUID(), name: 'Basalt' })
      .returning()
    projectId = project!.id
    const made = await db
      .insert(schema.apiKey)
      .values(
        [1, 2].map(() => ({
          projectId,
          keyHash: randomUUID(),
          keyPrefix: 'pk_live_x',
          createdBy: 'u',
        })),
      )
      .returning()
    keys = made.map((key) => key.id)
  })
  afterAll(async () => {
    await db.delete(schema.project).where(eq(schema.project.organizationId, organizationId))
  })

  const sum = (keyId: string, over: Partial<CallSum> = {}): CallSum => ({
    keyId,
    day: '2026-12-31',
    kind: 'theme',
    source: 'studio',
    calls: 1,
    refused: 0,
    bytes: 100,
    ...over,
  })
  const save = (rows: CallSum[]) => db.transaction((tx) => lib.addToSaved(tx, rows))
  const saved = () =>
    db
      .select()
      .from(schema.callCount)
      .where(inArray(schema.callCount.keyId, keys))
      .orderBy(asc(schema.callCount.day), asc(schema.callCount.source))

  it('adds to what is there', async () => {
    await save([sum(keys[0]!, { calls: 40, refused: 2, bytes: 5_000_000_000 })])
    await save([sum(keys[0]!, { calls: 2, refused: 1, bytes: 5_000_000_000 })])
    expect(await saved()).toEqual([sum(keys[0]!, { calls: 42, refused: 3, bytes: 10_000_000_000 })])
  })

  it('saves more rows than fit in one statement', async () => {
    const days = Array.from({ length: 10_000 }, (_, i) =>
      new Date(Date.UTC(2000, 0, 1 + i)).toISOString().slice(0, 10),
    )
    await save(days.map((day) => sum(keys[0]!, { day })))
    expect(await saved()).toHaveLength(10_000)
  })

  it('keeps days and who answered apart', async () => {
    await save([
      sum(keys[0]!),
      sum(keys[0]!, { source: 'cdn', calls: 24 }),
      sum(keys[0]!, { day: '2027-01-01' }),
    ])
    expect((await saved()).map((r) => [r.day, r.source, r.calls])).toEqual([
      ['2026-12-31', 'cdn', 24],
      ['2026-12-31', 'studio', 1],
      ['2027-01-01', 'studio', 1],
    ])
  })

  it('🔴 a deleted key does not take the others with it', async () => {
    const [gone, here] = keys as [string, string]
    await db.delete(schema.apiKey).where(eq(schema.apiKey.id, gone))
    await save([sum(gone), sum(here)])
    expect(await saved()).toEqual([sum(here)])
    await expect(save([sum(gone)])).resolves.toBeUndefined()
  })

  it('🔴 does not wait for a key that is being deleted', async () => {
    const [going, here] = keys as [string, string]

    await db.transaction(async (tx) => {
      await tx.delete(schema.apiKey).where(eq(schema.apiKey.id, going))
      const saving = Promise.race([
        save([sum(going), sum(here)]).then(() => 'saved'),
        new Promise((done) => setTimeout(() => done('waited'), 1500)),
      ])
      expect(await saving).toBe('saved')
    })
    expect(await saved()).toEqual([sum(here)])
  })

  it('goes away with the brand', async () => {
    await save([sum(keys[0]!)])
    await db.delete(schema.project).where(eq(schema.project.id, projectId))
    expect(await saved()).toEqual([])
  })

  it('two processes that save the same keys at once lose nothing', async () => {
    const rows = keys.map((id) => sum(id))
    await Promise.all(Array.from({ length: 8 }, () => save(rows)))
    expect((await saved()).map((r) => r.calls)).toEqual([8, 8])
  })

  it('deletes what is older than 13 months and keeps the day itself', async () => {
    await save(['2025-02-27', '2025-02-28', '2026-03-31'].map((day) => sum(keys[0]!, { day })))
    // 13 months before 31 March 2026 is the last day of February 2025.
    expect(await lib.deleteOldCallCounts(new Date('2026-03-31T12:00:00Z'))).toBeGreaterThan(0)
    expect((await saved()).map((r) => r.day)).toEqual(['2025-02-28', '2026-03-31'])
  })

  it('deletes how close a key was to its limit after the same time', async () => {
    const load = (day: string) => ({ keyId: keys[0]!, day, busiest: 1, limited: 0 })
    await db.transaction((tx) => lib.addLoadsToSaved(tx, [load('2025-02-27'), load('2025-02-28')]))
    await lib.deleteOldCallCounts(new Date('2026-03-31T12:00:00Z'))
    const left = await db.select().from(schema.keyLoad).where(eq(schema.keyLoad.keyId, keys[0]!))
    expect(left.map((r) => r.day)).toEqual(['2025-02-28'])
  })
})
