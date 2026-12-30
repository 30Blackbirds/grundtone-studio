import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fakeEvent, mockH3 } from '~~/tests/helpers/endpoint-fixtures'
import type { BrandsPayload } from '~~/server/lib/brands'

// brands.get.ts relies on Nuxt auto-imports for these two.
vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('defineRouteMeta', () => {})
vi.stubGlobal('createError', mockH3().createError)
vi.stubGlobal('getQuery', (e: { query: unknown }) => e.query)

vi.mock('h3', () => mockH3())

// Predicate builders return STRUCTURE, so the test can read which filters the
// activity query actually carries.
vi.mock('drizzle-orm', () => ({
  and: (...parts: unknown[]) => ({ op: 'and', parts: parts.filter(Boolean) }),
  desc: (col: unknown) => ({ op: 'desc', col }),
  eq: (col: unknown, val: unknown) => ({ op: 'eq', col, val }),
  inArray: (col: unknown, vals: unknown) => ({ op: 'inArray', col, vals }),
  notInArray: (col: unknown, vals: unknown) => ({ op: 'notInArray', col, vals }),
}))

const tables = {
  project: { _name: 'project', id: 'project.id', organizationId: 'project.organization_id' },
  client: { _name: 'client', organizationId: 'client.organization_id' },
  activeVersion: {
    _name: 'active_version',
    projectId: 'av.project_id',
    configVersionId: 'av.cv_id',
  },
  configVersion: {
    _name: 'config_version',
    id: 'cv.id',
    projectId: 'cv.project_id',
    status: 'cv.status',
  },
  auditLog: { _name: 'audit_log', organizationId: 'audit.organization_id', action: 'audit.action' },
}
vi.mock('~~/server/db/schema', () => tables)

const projectRows = [
  { id: 'p1', slug: 'shop', name: 'Shop', clientId: 'c1' },
  { id: 'p2', slug: 'secret', name: 'Secret', clientId: 'c2' },
]
const clientRows = [
  { id: 'c1', name: 'Perron Nord' },
  { id: 'c2', name: 'Havnekompagniet' },
  { id: 'c3', name: 'Empty' },
]

const queries: Array<{ table: string; where: unknown; limit?: number }> = []
vi.mock('~~/server/db', () => {
  const select = () => ({
    from: (table: { _name: string }) => {
      const q: { table: string; where: unknown; limit?: number } = {
        table: table._name,
        where: null,
      }
      queries.push(q)
      const rows: unknown[] =
        table._name === 'project' ? projectRows : table._name === 'client' ? clientRows : []
      const builder = {
        innerJoin: () => builder,
        where: (pred: unknown) => {
          q.where = pred
          return {
            orderBy: () => ({
              limit: (n: number) => {
                q.limit = n
                return Promise.resolve(rows)
              },
            }),
            then: (resolve: (r: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
          }
        },
      }
      return builder
    },
  })
  return { db: { select } }
})

const orgRole = { value: 'owner' }
const inTeam = { value: true }
vi.mock('~~/server/lib/org-lookup', () => ({
  lookupOrgBySlug: () =>
    Promise.resolve(
      inTeam.value ? { id: 'org-1', members: [{ userId: 'user-1', role: orgRole.value }] } : null,
    ),
}))

type Verdict = 'allowed' | 'denied' | 'unavailable'
const verdicts: Record<string, Record<string, Verdict>> = {}
vi.mock('~~/server/lib/authorizer', () => ({
  batchCheckProjects: (_e: unknown, ids: string[], action: string) =>
    Promise.resolve(Object.fromEntries(ids.map((id) => [id, verdicts[action]?.[id] ?? 'denied']))),
}))
vi.mock('~~/server/lib/project-access', () => ({
  orgRoleHelpers: { canManageOrgMembers: (r: string) => r === 'owner' || r === 'manager' },
}))

const route = await import('./brands.get')
const handler = route.default as unknown as (event: unknown) => Promise<BrandsPayload>
const { AUDIT_ACTIONS } = await import('~~/utils/audit-actions')

function find(node: unknown, op: string): { col: unknown; vals: unknown } | null {
  if (!node || typeof node !== 'object') return null
  const n = node as { op?: string; parts?: unknown[]; col?: unknown; vals?: unknown }
  if (n.op === op) return { col: n.col, vals: n.vals }
  for (const p of n.parts ?? []) {
    const hit = find(p, op)
    if (hit) return hit
  }
  return null
}

const event = (organizationSlug = 'acme') =>
  Object.assign(fakeEvent({ context: { auth: { sub: 'user-1', tenant: 'org-1' } } } as never), {
    query: { organizationSlug },
  })

beforeEach(() => {
  queries.length = 0
  orgRole.value = 'owner'
  inTeam.value = true
  verdicts.can_view = { p1: 'allowed', p2: 'allowed' }
  verdicts.can_edit = { p1: 'allowed' }
})

describe('GET /api/brands: latest changes', () => {
  it('keeps draft saves out of the activity query itself, before the 8-row limit', async () => {
    await handler(event())

    const activity = queries.find((q) => q.table === 'audit_log')
    expect(activity).toBeDefined()
    expect(activity!.limit).toBe(8)
    expect(find(activity!.where, 'eq')).toMatchObject({ col: tables.auditLog.organizationId })
    expect(find(activity!.where, 'notInArray')).toEqual({
      col: tables.auditLog.action,
      vals: [
        'config.draft_saved',
        'asset.font_uploaded',
        'asset.logo_uploaded',
        'asset.icon_uploaded',
        'audit.exported',
      ],
    })
  })

  it('only excludes actions that exist in the audit action list', () => {
    expect(route.FEED_EXCLUDED_ACTIONS.length).toBeGreaterThan(0)
    for (const action of route.FEED_EXCLUDED_ACTIONS) expect(AUDIT_ACTIONS).toContain(action)
  })

  it('does not query the audit log at all for a plain member (control)', async () => {
    orgRole.value = 'member'
    const res = await handler(event())

    expect(queries.some((q) => q.table === 'audit_log')).toBe(false)
    expect(res.activity).toEqual([])
  })
})

describe('GET /api/brands: which brands', () => {
  const names = async () => (await handler(event())).brands.map((b) => [b.name, b.canEdit])

  it('lists only brands the person may see, and says which they may edit', async () => {
    expect(await names()).toEqual([
      ['Secret', false],
      ['Shop', true],
    ])
    verdicts.can_view = { p1: 'allowed' }
    expect(await names()).toEqual([['Shop', true]])
  })

  it('answers 503 when access cannot be checked, never an empty list', async () => {
    verdicts.can_view = { p1: 'unavailable', p2: 'unavailable' }
    await expect(handler(event())).rejects.toMatchObject({ statusCode: 503 })
  })

  it('answers 404 outside the team and 400 without a team', async () => {
    await expect(handler(event(''))).rejects.toMatchObject({ statusCode: 400 })
    inTeam.value = false
    await expect(handler(event())).rejects.toMatchObject({ statusCode: 404 })
  })

  it('lets everyone in the team but billing create a brand, as the server does', async () => {
    for (const [role, may] of [
      ['owner', true],
      ['member', true],
      ['billing', false],
    ] as const) {
      orgRole.value = role
      expect((await handler(event())).canCreate, role).toBe(may)
    }
  })
})

describe('GET /api/brands: clients', () => {
  const answer = async (role: string) => {
    orgRole.value = role
    const { clients, canRenameClients, canDeleteClients } = await handler(event())
    return [clients.map((c) => c.name), canRenameClients, canDeleteClients]
  }

  it('gives everybody who makes brands all clients of the team, and says what they may do', async () => {
    const all = ['Empty', 'Havnekompagniet', 'Perron Nord']
    expect(await answer('owner')).toEqual([all, true, true])
    expect(await answer('manager')).toEqual([all, true, false])
    expect(await answer('member')).toEqual([all, false, false])
    const read = queries.find((q) => q.table === 'client')
    expect(read!.where).toMatchObject({ col: tables.client.organizationId, val: 'org-1' })
  })

  it('gives nobody else the name of a client whose brands they cannot see', async () => {
    verdicts.can_view = { p1: 'allowed' }
    expect(await answer('billing')).toEqual([['Perron Nord'], false, false])
  })

  it('says which client a brand is under', async () => {
    const { brands } = await handler(event())
    expect(brands.map((b) => [b.name, b.clientId])).toEqual([
      ['Secret', 'c2'],
      ['Shop', 'c1'],
    ])
  })
})
