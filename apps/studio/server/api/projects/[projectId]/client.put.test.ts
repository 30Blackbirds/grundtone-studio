import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG, PROJECT } from '~~/tests/helpers/endpoint-fixtures'

// The refusals and the entries in the log. What is stored: clients.pg.test.ts.

vi.mock('h3', () => mockH3())
vi.mock('~~/server/db', () => ({ db: {} }))
const audited = vi.fn()
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: (_event: unknown, entry: unknown) => audited(entry),
}))
const moveBrand = vi.fn()
vi.mock('~~/server/lib/clients', async (actual) => ({
  ...(await actual<typeof import('~~/server/lib/clients')>()),
  moveBrand: (...a: unknown[]) => moveBrand(...a),
}))
const requireProjectAccess = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  orgRoleHelpers: {},
  requireProjectAccess: (...a: unknown[]) => requireProjectAccess(...a),
}))
let members: { userId: string; role: string }[]
vi.mock('~~/server/lib/org-lookup', () => ({
  lookupOrgBySlug: () => Promise.resolve({ ...ORG, members }),
}))

const handler = (await import('./client.put')).default as unknown as (
  e: unknown,
) => Promise<unknown>
const context = { auth: { sub: 'user-1', tenant: ORG.id } }
const run = (body: unknown) =>
  handler(fakeEvent({ params: { projectId: PROJECT.id }, body, context }))
const north = { id: '00000000-0000-4000-8000-00000000000a', name: 'Perron Nord' }
const harbour = { id: '00000000-0000-4000-8000-00000000000b', name: 'Havnekompagniet' }

beforeEach(() => {
  vi.clearAllMocks()
  members = [{ userId: 'user-1', role: 'member' }]
  requireProjectAccess.mockResolvedValue({ organization: ORG, project: PROJECT, userId: 'user-1' })
  moveBrand.mockResolvedValue({ previous: north, client: { ...harbour, created: false } })
})

describe('PUT /api/projects/[projectId]/client', () => {
  it('needs an editor of the brand', async () => {
    requireProjectAccess.mockRejectedValue(Object.assign(new Error('no'), { statusCode: 403 }))
    await expect(run({ client: null })).rejects.toMatchObject({ statusCode: 403 })
    expect(requireProjectAccess).toHaveBeenCalledWith(expect.anything(), PROJECT.id, 'editor')
    expect(moveBrand).not.toHaveBeenCalled()
  })

  it('needs somebody in the team, not only in the brand', async () => {
    members = []
    await expect(run({ client: null })).rejects.toMatchObject({ statusCode: 403 })
    expect(moveBrand).not.toHaveBeenCalled()
  })

  it.each([
    [{}],
    [{ client: { id: 'x' } }],
    [{ client: { name: '  ' } }],
    [{ client: { name: 'x'.repeat(121) } }],
    [{ client: { id: north.id, name: 'both' } }],
  ])('refuses %j', async (body) => {
    await expect(run(body)).rejects.toMatchObject({ statusCode: 400 })
    expect(moveBrand).not.toHaveBeenCalled()
  })

  it('moves the brand and writes both clients in the log', async () => {
    await expect(run({ client: { id: harbour.id } })).resolves.toEqual({ client: harbour })
    expect(moveBrand).toHaveBeenCalledWith(
      { id: PROJECT.id, organizationId: ORG.id },
      { id: harbour.id },
    )
    expect(audited).toHaveBeenCalledExactlyOnceWith({
      organizationId: ORG.id,
      action: 'project.client_changed',
      targetType: 'project',
      targetId: PROJECT.id,
      targetLabel: PROJECT.name,
      before: { client: 'Perron Nord' },
      after: { client: 'Havnekompagniet' },
    })
  })

  it('writes a new client in the log too', async () => {
    moveBrand.mockResolvedValue({ previous: null, client: { ...harbour, created: true } })
    await run({ client: { name: ' Havnekompagniet ' } })
    expect(moveBrand).toHaveBeenCalledWith(expect.anything(), { name: 'Havnekompagniet' })
    expect(audited.mock.calls.map(([entry]) => entry.action)).toEqual([
      'client.created',
      'project.client_changed',
    ])
  })

  it('writes nothing when the brand was there already', async () => {
    moveBrand.mockResolvedValue({ previous: north, client: { ...north, created: false } })
    await run({ client: { id: north.id } })
    moveBrand.mockResolvedValue({ previous: null, client: null })
    await expect(run({ client: null })).resolves.toEqual({ client: null })
    expect(audited).not.toHaveBeenCalled()
  })

  it('answers 404 when the brand was deleted meanwhile', async () => {
    moveBrand.mockResolvedValue(undefined)
    await expect(run({ client: null })).rejects.toMatchObject({ statusCode: 404 })
  })
})
