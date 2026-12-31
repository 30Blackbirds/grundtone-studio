import { randomUUID } from 'node:crypto'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Against a REAL Postgres: which keys are a team's own is decided by the query.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}
const purgeKeys = vi.fn()
vi.mock('./bunny', () => ({
  purgeKeys: (prefixes: string[]) => purgeKeys(prefixes),
  purgeProjectCdn: async () => 0,
}))

describe.skipIf(!DATABASE_URL)('clearing the CDN for a team (real Postgres)', () => {
  let db: typeof import('~~/server/db').db
  let schema: typeof import('~~/server/db/schema')
  let lib: typeof import('./clear-cdn')
  let served: typeof import('./served')
  let team: string
  const teams: string[] = []

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    lib = await import('./clear-cdn')
    served = await import('./served')
  })
  beforeEach(() => {
    team = `cc-${randomUUID()}`
    teams.push(team)
    purgeKeys.mockReset().mockResolvedValue(true)
  })
  afterAll(async () => {
    await db.delete(schema.project).where(inArray(schema.project.organizationId, teams))
    await db.delete(schema.auditLog).where(inArray(schema.auditLog.organizationId, teams))
  })

  async function brand(organizationId: string, ...prefixes: string[]) {
    const [row] = await db
      .insert(schema.project)
      .values({ organizationId, slug: randomUUID(), name: 'Basalt' })
      .returning()
    if (prefixes.length) {
      await db.insert(schema.apiKey).values(
        prefixes.map((keyPrefix) => ({
          projectId: row!.id,
          keyHash: randomUUID(),
          keyPrefix,
          createdBy: 'u',
        })),
      )
    }
    return row!.id
  }

  it("🔴 clears every working key of the team's brands, and no other team's", async () => {
    await brand(team, 'pk_live_a', 'pk_live_stopped')
    await brand(team, 'pk_live_b')
    const other = `cc-${randomUUID()}`
    teams.push(other)
    await brand(other, 'pk_live_other')
    await db
      .update(schema.apiKey)
      .set({ revokedAt: new Date() })
      .where(eq(schema.apiKey.keyPrefix, 'pk_live_stopped'))
    expect(await lib.clearTeamCdn(team)).toEqual({ keys: 2, cleared: true })
    expect(purgeKeys.mock.calls.flat(2).sort()).toEqual(['pk_live_a', 'pk_live_b'])
  })

  it("🔴 forgets Studio's own copy before the CDN is asked", async () => {
    const id = await brand(team, 'pk_live_a')
    const read = (body: string) =>
      served.servedFile(id, 'tokens.css', async () => ({ body, etag: body }))
    await read('old')
    expect((await read('new'))!.body).toBe('old')
    let whenAsked = ''
    purgeKeys.mockImplementation(async () => {
      whenAsked = (await read('new'))!.body as string
      return true
    })
    await lib.clearTeamCdn(team)
    expect(whenAsked).toBe('new')
  })

  it('asks for twenty keys at a time, and goes on when some fail', async () => {
    await brand(team, ...Array.from({ length: 45 }, (_, i) => `pk_live_${i}`))
    purgeKeys.mockResolvedValueOnce(false)
    expect(await lib.clearTeamCdn(team)).toEqual({ keys: 45, cleared: false })
    expect(purgeKeys.mock.calls.map(([p]) => p.length)).toEqual([20, 20, 5])
  })

  it('knows when a person last cleared it', async () => {
    expect(await lib.lastClearedAt(team)).toBeNull()
    const log = (action: string, day: number) => ({
      organizationId: team,
      action,
      createdAt: new Date(Date.UTC(2026, 11, day)),
    })
    await db
      .insert(schema.auditLog)
      .values([log('cdn.cleared', 8), log('cdn.cleared', 3), log('config.published', 20)])
    expect(await lib.lastClearedAt(team)).toBe('2026-12-08T00:00:00.000Z')
  })
})
