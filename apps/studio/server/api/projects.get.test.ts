import { describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG } from '~~/tests/helpers/endpoint-fixtures'

// Which brands are in the list, and with them which clients.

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
vi.mock('~~/server/lib/org-lookup', () => ({
  lookupOrgBySlug: async () => ({ ...ORG, members: [] }),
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

describe('GET /api/projects', () => {
  it('lists only brands the caller may see, with their clients', async () => {
    view = { p1: 'allowed', p2: 'denied', p3: 'allowed' }
    expect(await names()).toEqual(['Perron Nord', null])
    view = { p1: 'denied', p2: 'denied', p3: 'denied' }
    expect(await names()).toEqual([])
  })

  it('🔴 answers 503 when access cannot be checked, never a shorter list', async () => {
    view = { p1: 'allowed', p2: 'unavailable', p3: 'allowed' }
    await expect(names()).rejects.toMatchObject({ statusCode: 503 })
  })
})
