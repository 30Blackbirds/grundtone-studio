import { beforeEach, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG, PROJECT } from '~~/tests/helpers/endpoint-fixtures'

const h3 = mockH3()
vi.stubGlobal('defineEventHandler', h3.defineEventHandler)
vi.stubGlobal('getRouterParam', h3.getRouterParam)
vi.stubGlobal('createError', h3.createError)
vi.stubGlobal('defineRouteMeta', () => {})

const VERSIONS = [
  { id: 'v3', publishedBy: 'machine:k-1', publishedByEmail: null },
  { id: 'v2', publishedBy: 'joan', publishedByEmail: 'joan@example.com' },
  { id: 'v1', publishedBy: 'me', publishedByEmail: 'me@example.com' },
]
vi.mock('~~/server/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => Object.assign(Promise.resolve([]), { orderBy: async () => VERSIONS }),
      }),
    }),
  },
}))
vi.mock('~~/server/lib/audit-actors', () => ({
  resolveMachineActors: async () => new Map([['machine:k-1', { name: 'CI', keyPrefix: 'sk_1' }]]),
}))
const seesTeam = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: async () => ({ userId: 'me', project: PROJECT, organization: ORG }),
  seesTeam: (...a: unknown[]) => seesTeam(...a),
}))

const handler = (await import('./versions.get')).default as unknown as (
  e: unknown,
) => Promise<{ versions: Record<string, unknown>[] }>
const publishers = async () =>
  (await handler(fakeEvent({ params: { projectId: PROJECT.id } }))).versions.map((v) => [
    v.publishedBy,
    v.publishedByEmail,
    v.publishedByKey !== null,
  ])

beforeEach(() => {
  seesTeam.mockReset()
})

it('says who published each version to people in the team', async () => {
  seesTeam.mockResolvedValue(true)
  expect(await publishers()).toEqual([
    ['machine:k-1', null, true],
    ['joan', 'joan@example.com', false],
    ['me', 'me@example.com', false],
  ])
  expect(seesTeam).toHaveBeenCalledWith(expect.anything(), ORG.id)
})

it('🔴 names nobody but themselves to someone with only this brand', async () => {
  seesTeam.mockResolvedValue(false)
  expect(await publishers()).toEqual([
    [null, null, true],
    [null, null, false],
    ['me', 'me@example.com', false],
  ])
})
