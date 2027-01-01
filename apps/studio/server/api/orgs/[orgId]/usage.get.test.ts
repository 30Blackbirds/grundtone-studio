import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3 } from '~~/tests/helpers/endpoint-fixtures'
import type { UsageScope } from '~~/server/lib/usage'

// Who gets which numbers. How they are added up is lib/usage.pg.test.ts.
vi.stubGlobal('defineRouteMeta', () => {})
vi.mock('h3', () => mockH3())
vi.mock('drizzle-orm', () => ({ eq: (col: unknown, val: unknown) => ({ col, val }) }))
vi.mock('~~/server/db/schema', () => ({ project: { organizationId: 'org' } }))

const C1 = '00000000-0000-4000-8000-0000000000c1'
const [BASALT, GRANIT, SKIFER] = [1, 2, 3].map(
  (n) => `00000000-0000-4000-8000-00000000000${n}`,
) as [string, string, string]
const wheres: unknown[] = []
vi.mock('~~/server/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: async (w: unknown) => {
          wheres.push(w)
          return [
            { id: BASALT, clientId: C1 },
            { id: GRANIT, clientId: null },
            { id: SKIFER, clientId: C1 },
          ]
        },
      }),
    }),
  },
}))
let may: Record<string, Record<string, string>>
vi.mock('~~/server/lib/authorizer', () => ({
  batchCheckProjects: async (_e: unknown, _ids: string[], action: string) => may[action],
}))
let role: string | null = 'viewer'
vi.mock('~~/server/lib/project-access', async (original) => ({
  orgRoleHelpers: (await original<typeof import('~~/server/lib/project-access')>()).orgRoleHelpers,
  orgRoleOf: async () => role,
}))
vi.mock('~~/server/lib/org-lookup', () => ({
  lookupOrgById: async () => ({ members: [{}, {}, {}] }),
}))
const asked: { scope: UsageScope; days: number }[] = []
vi.mock('~~/server/lib/usage', () => ({
  USAGE_PERIODS: [7, 30, 90],
  readUsage: async (scope: UsageScope, days: number) => {
    asked.push({ scope, days })
    return { days: [] }
  },
}))
vi.mock('~~/server/lib/team-use', () => ({
  readTeamUse: async (_org: string, people: number) => ({ people }),
}))
vi.mock('~~/server/lib/clear-cdn', () => ({ lastClearedAt: async (org: string) => `of ${org}` }))
vi.mock('~~/server/lib/cdn-counts', () => ({
  countingSource: async () => ({ cdn: false, cdnReadUntil: null }),
}))

const { default: handler } = await import('./usage.get')
const get = (query: Record<string, string> = {}, sub = 'user-1') =>
  (handler as unknown as (e: unknown) => Promise<Record<string, unknown>>)(
    fakeEvent({ params: { orgId: 'org-1' }, query, context: { auth: { sub, tenant: 'org-1' } } }),
  )
const scope = () => asked.at(-1)!.scope

beforeEach(() => {
  asked.length = wheres.length = 0
  role = 'viewer'
  may = {
    can_view: { [BASALT]: 'allowed', [GRANIT]: 'allowed', [SKIFER]: 'denied' },
    can_edit: { [BASALT]: 'allowed', [GRANIT]: 'allowed', [SKIFER]: 'denied' },
    can_admin: { [BASALT]: 'allowed', [GRANIT]: 'denied', [SKIFER]: 'denied' },
  }
})

describe('GET /api/orgs/[orgId]/usage', () => {
  it('🔴 gives sums for what the caller may see, apps for what they may edit, and all keys as an owner', async () => {
    const answer = await get()
    expect(wheres).toEqual([{ col: 'org', val: 'org-1' }])
    expect(scope()).toEqual({
      organizationId: 'org-1',
      brandIds: [BASALT, GRANIT],
      appBrandIds: [BASALT, GRANIT],
      adminBrandIds: [BASALT],
      teamKeys: 'sums',
    })
    expect(asked[0]!.days).toBe(30)
    expect(answer).toMatchObject({ team: { people: 3 }, counting: { cdn: false } })
    expect(answer.cdnClearedAt).toBe('of org-1')
  })

  it('lists the keys that make brands only for those who may make them', async () => {
    role = 'editor'
    await get()
    expect(scope().teamKeys).toBe('sums')
    role = 'owner'
    await get()
    expect(scope().teamKeys).toBe('listed')
  })

  it.each([
    [{ client: C1 }, [BASALT]],
    [{ client: 'none' }, [GRANIT]],
    [{ brand: GRANIT }, [GRANIT]],
  ])('%j is only those brands, without the rest of the team', async (query, brandIds) => {
    role = 'owner'
    const answer = await get(query)
    expect(scope()).toMatchObject({ brandIds, teamKeys: 'none' })
    expect(answer.team).toBeNull()
    expect(answer.cdnClearedAt).toBeNull()
  })

  it('🔴 a brand the caller may not see is not found, as one that is not there', async () => {
    await expect(get({ brand: SKIFER })).rejects.toMatchObject({ statusCode: 404 })
    await expect(get({ brand: SKIFER.replace(/3$/, '9') })).rejects.toMatchObject({
      statusCode: 404,
    })
    await expect(get({ brand: GRANIT, client: C1 })).rejects.toMatchObject({ statusCode: 404 })
    const gone = '00000000-0000-4000-8000-0000000000c9'
    await expect(get({ client: gone })).rejects.toMatchObject({ statusCode: 404 })
    expect(asked).toEqual([])
  })

  it('takes 7, 30 and 90 days and nothing else', async () => {
    await get({ days: '90' })
    expect(asked[0]!.days).toBe(90)
    for (const days of ['365', '0', 'x']) {
      await expect(get({ days })).rejects.toMatchObject({ statusCode: 400 })
    }
    await expect(get({ brand: 'x' })).rejects.toMatchObject({ statusCode: 400 })
  })

  it('🔴 gives someone with only chosen brands those, and nothing of the team', async () => {
    role = null
    const answer = await get()
    expect(scope()).toMatchObject({ brandIds: [BASALT, GRANIT], teamKeys: 'none' })
    expect(answer).toMatchObject({ team: null, cdnClearedAt: null })
  })

  it('refuses who can see nothing in the team, and keys', async () => {
    role = null
    may.can_view = { [BASALT]: 'denied', [GRANIT]: 'denied', [SKIFER]: 'denied' }
    await expect(get()).rejects.toMatchObject({ statusCode: 403 })
    role = 'owner'
    await expect(get({}, 'machine:k1')).rejects.toMatchObject({ statusCode: 403 })
    expect(asked).toEqual([])
  })

  it.each(['can_view', 'can_edit', 'can_admin'])('says so when %s cannot be read', async (what) => {
    may[what]![GRANIT] = 'unavailable'
    await expect(get()).rejects.toMatchObject({ statusCode: 503 })
  })
})
