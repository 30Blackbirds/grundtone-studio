import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CallSum, KeyLoad } from './call-counts'
import type { UsageScope } from './usage'

// Against a REAL Postgres: every number here is added up by the database.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}
const NOW = new Date('2026-12-31T12:00:00Z')

describe.skipIf(!DATABASE_URL)('what a team uses (real Postgres)', () => {
  let db: typeof import('~~/server/db').db
  let schema: typeof import('~~/server/db/schema')
  let counts: typeof import('./call-counts')
  let readUsage: typeof import('./usage').readUsage
  let readTeamUse: typeof import('./team-use').readTeamUse
  let organizationId: string
  let basalt: string
  let granit: string
  let web: string
  let shop: string
  let maker: string
  const teams: string[] = []

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    counts = await import('./call-counts')
    ;({ readUsage } = await import('./usage'))
    ;({ readTeamUse } = await import('./team-use'))
  })
  beforeEach(async () => {
    organizationId = `us-${randomUUID()}`
    teams.push(organizationId)
    const brands = await db
      .insert(schema.project)
      .values(
        ['Basalt', 'Granit'].map((name) => ({ organizationId, slug: name.toLowerCase(), name })),
      )
      .returning()
    ;[basalt, granit] = brands.map((b) => b.id) as [string, string]
    const key = { keyPrefix: 'pk_live_x', createdBy: 'u' }
    const keys = await db
      .insert(schema.apiKey)
      .values([
        { ...key, projectId: basalt, keyHash: randomUUID(), name: 'Website', rateLimit: 600 },
        { ...key, projectId: granit, keyHash: randomUUID(), name: 'Shop' },
        {
          ...key,
          organizationId,
          keyHash: randomUUID(),
          name: 'Maker',
          keyType: 'provisioning',
          appKind: null,
        },
      ])
      .returning()
    ;[web, shop, maker] = keys.map((k) => k.id) as [string, string, string]
  })
  afterAll(async () => {
    for (const team of teams) {
      await db.delete(schema.project).where(eq(schema.project.organizationId, team))
      await db.delete(schema.apiKey).where(eq(schema.apiKey.organizationId, team))
      await db.delete(schema.client).where(eq(schema.client.organizationId, team))
    }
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
  const save = (rows: CallSum[], loads: KeyLoad[] = []) =>
    db.transaction(async (tx) => {
      await counts.addToSaved(tx, rows)
      await counts.addLoadsToSaved(tx, loads)
    })
  const all = (): UsageScope => ({
    organizationId,
    brandIds: [basalt, granit],
    appBrandIds: [basalt, granit],
    adminBrandIds: [basalt, granit],
    teamKeys: 'listed',
  })

  it('adds up the days, the period before, the kinds and what the CDN answered', async () => {
    await save([
      sum(web, { calls: 40, refused: 2, bytes: 5_000_000_000 }),
      sum(web, { calls: 960, source: 'cdn', bytes: 10 }),
      sum(shop, { calls: 5, kind: 'font', day: '2026-12-25' }),
      sum(maker, { calls: 7, kind: 'api' }),
      // The last day of the period before, its first day, and one too old.
      sum(web, { calls: 11, day: '2026-12-24' }),
      sum(web, { calls: 13, day: '2026-12-18' }),
      sum(web, { calls: 1000, day: '2026-12-17' }),
    ])
    const usage = await readUsage(all(), 7, NOW)
    expect(usage.days.map((d) => d.day)).toEqual([
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
    ])
    expect(usage.days[0]).toEqual({ day: '2026-12-25', files: 5, api: 0, refused: 0, bytes: 100 })
    expect(usage.days[1]).toEqual({ day: '2026-12-26', files: 0, api: 0, refused: 0, bytes: 0 })
    expect(usage.days[6]).toEqual({
      day: '2026-12-31',
      files: 1000,
      api: 7,
      refused: 2,
      bytes: 5_000_000_110,
    })
    expect(usage.before).toEqual({ files: 24, api: 0, refused: 0, bytes: 200 })
    expect(usage.files).toEqual([
      { kind: 'theme', calls: 1000, bytes: 5_000_000_010 },
      { kind: 'font', calls: 5, bytes: 100 },
      { kind: 'image', calls: 0, bytes: 0 },
    ])
    expect(usage.answeredByCdn).toBe(960)
    expect(usage.apps.map((a) => [a.name, a.brandId, a.calls, a.refused])).toEqual([
      ['Website', basalt, 1000, 2],
      ['Maker', null, 7, 0],
      ['Shop', granit, 5, 0],
    ])
  })

  it('🔴 holds only the brands it is asked about, and lists only the apps it may', async () => {
    await save([
      sum(web, { calls: 3 }),
      sum(shop, { calls: 50 }),
      sum(maker, { calls: 700, kind: 'api' }),
    ])
    const one = await readUsage(
      {
        organizationId,
        brandIds: [basalt],
        appBrandIds: [basalt],
        adminBrandIds: [basalt],
        teamKeys: 'none',
      },
      7,
      NOW,
    )
    expect(one.days.at(-1)).toMatchObject({ files: 3, api: 0 })
    expect(one.apps.map((a) => a.name)).toEqual(['Website'])

    const viewer = await readUsage(
      { ...all(), appBrandIds: [], adminBrandIds: [], teamKeys: 'sums' },
      7,
      NOW,
    )
    expect(viewer.days.at(-1)).toMatchObject({ files: 53, api: 700 })
    expect(viewer.apps).toEqual([])

    const none = await readUsage(
      { organizationId, brandIds: [], appBrandIds: [], adminBrandIds: [], teamKeys: 'none' },
      7,
      NOW,
    )
    expect(none.days.every((d) => d.files === 0)).toBe(true)
    expect(none.apps).toEqual([])
  })

  it('🔴 an editor of a brand gets its test keys and not its other keys', async () => {
    const key = { projectId: basalt, keyPrefix: 'x', createdBy: 'u' }
    await db.insert(schema.apiKey).values([
      { ...key, keyHash: randomUUID(), name: 'Try', environment: 'test' },
      {
        ...key,
        keyHash: randomUUID(),
        name: 'Server',
        environment: 'test',
        keyType: 'secret',
        appKind: null,
      },
    ])
    const editor = await readUsage({ ...all(), adminBrandIds: [granit] }, 7, NOW)
    expect(editor.apps.map((a) => a.name).sort()).toEqual(['Maker', 'Shop', 'Try'])
  })

  it('says how close an app came to its limit, and the last day it met it', async () => {
    const load = (over: Partial<KeyLoad>) => ({
      keyId: web,
      day: '2026-12-31',
      busiest: 1,
      limited: 0,
      ...over,
    })
    await save(
      [],
      [
        load({ day: '2026-12-20', busiest: 900, limited: 9 }),
        load({ day: '2026-12-26', busiest: 600, limited: 412 }),
        load({ day: '2026-12-28', busiest: 600, limited: 3 }),
        load({ busiest: 120 }),
      ],
    )
    // Saved again the same day: the highest stays, the refused are added up.
    await save([], [load({ busiest: 80, limited: 0 })])
    const [app] = (await readUsage(all(), 7, NOW)).apps.filter((a) => a.id === web)
    expect(app).toMatchObject({ busiest: 600, rateLimit: 600, limitedOn: '2026-12-28' })
    const quiet = (await readUsage(all(), 7, NOW)).apps.find((a) => a.id === shop)
    expect(quiet).toMatchObject({ busiest: 0, limitedOn: null, calls: 0 })
    const [saved] = await db
      .select()
      .from(schema.keyLoad)
      .where(eq(schema.keyLoad.day, '2026-12-31'))
      .then((rows) => rows.filter((r) => r.keyId === web))
    expect(saved!.busiest).toBe(120)
  })

  it('shows a stopped key only while the period has calls with it', async () => {
    await db
      .update(schema.apiKey)
      .set({ revokedAt: NOW })
      .where(eq(schema.apiKey.projectId, granit))
    const names = async () => (await readUsage(all(), 7, NOW)).apps.map((a) => [a.name, a.stopped])
    expect(await names()).not.toContainEqual(['Shop', true])
    await save([sum(shop)])
    expect(await names()).toContainEqual(['Shop', true])
  })

  it('counts what the team has made', async () => {
    await db.insert(schema.client).values({ organizationId, name: 'Perron Nord' })
    const tokens = (...files: string[]) => ({
      typography: {
        slots: {
          heading: { source: 'custom', files: Object.fromEntries(files.map((f, i) => [i, f])) },
          body: { source: 'curated', family: 'inter', weights: [400] },
        },
      },
    })
    const [live] = await db
      .insert(schema.configVersion)
      .values([
        { projectId: basalt, version: 2, status: 'published', tokensJson: tokens('fonts/a.woff2') },
        // Not live any more, so its file is not in use.
        {
          projectId: basalt,
          version: 1,
          status: 'published',
          tokensJson: tokens('fonts/old.woff2'),
        },
        {
          projectId: basalt,
          version: 3,
          status: 'draft',
          tokensJson: tokens('fonts/a.woff2', 'fonts/b.woff2'),
        },
        { projectId: granit, version: 1, status: 'draft', tokensJson: tokens('fonts/a.woff2') },
      ])
      .returning()
    await db
      .insert(schema.activeVersion)
      .values({ projectId: basalt, configVersionId: live!.id, activatedBy: 'u' })
    await db.update(schema.apiKey).set({ revokedAt: NOW }).where(eq(schema.apiKey.id, shop))
    expect(await readTeamUse(organizationId, 4)).toEqual({
      clients: 1,
      liveBrands: 1,
      liveBrandLimit: null,
      keys: 2,
      people: 4,
      fontFiles: 3,
      versions: 2,
    })
  })
})
