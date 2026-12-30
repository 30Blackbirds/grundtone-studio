import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG } from '~~/tests/helpers/endpoint-fixtures'

// Who gets the name of a client. The rest of the list is not covered here.

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('defineRouteMeta', () => {})
vi.stubGlobal('createError', mockH3().createError)
vi.stubGlobal('getQuery', () => ({ organizationSlug: ORG.slug }))
const rows = [
  { id: 'p1', name: 'Shop', clientId: 'c1', client: { id: 'c1', name: 'Perron Nord' } },
  { id: 'p2', name: 'Secret', clientId: 'c2', client: { id: 'c2', name: 'Havnekompagniet' } },
  { id: 'p3', name: 'Own', clientId: null, client: null },
]
vi.mock('~~/server/db', () => ({
  db: { select: () => ({ from: () => ({ leftJoin: () => ({ where: async () => rows }) }) }) },
}))
let role: string
vi.mock('~~/server/lib/org-lookup', () => ({
  lookupOrgBySlug: async () => ({ ...ORG, members: [{ userId: 'user-1', role }] }),
}))
let view: Record<string, string>
vi.mock('~~/server/lib/authorizer', () => ({ batchCheckProjects: async () => view }))

const handler = (await import('./projects.get')).default as unknown as (
  e: unknown,
) => Promise<typeof rows>
const names = async () =>
  (await handler(fakeEvent({ context: { auth: { sub: 'user-1', tenant: ORG.id } } }))).map(
    (p) => p.client?.name ?? p.clientId,
  )

beforeEach(() => {
  view = { p1: 'denied', p2: 'denied' }
})

describe('GET /api/projects: clients', () => {
  it('gives them to everybody in the team who makes brands', async () => {
    role = 'member'
    expect(await names()).toEqual(['Perron Nord', 'Havnekompagniet', null])
  })

  it('gives billing only those of brands they may see', async () => {
    role = 'billing'
    expect(await names()).toEqual([null, null, null])
    view = { p1: 'allowed', p2: 'unavailable' }
    expect(await names()).toEqual(['Perron Nord', null, null])
  })
})
