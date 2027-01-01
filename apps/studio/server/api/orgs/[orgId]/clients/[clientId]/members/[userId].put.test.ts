import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG } from '~~/tests/helpers/endpoint-fixtures'

// Who may give and take a client. What is stored, and the log: lib/reach.pg.test.ts.

vi.mock('h3', () => mockH3())
vi.mock('~~/server/db', () => ({ db: 'DB' }))
const setClientRole = vi.fn()
vi.mock('~~/server/lib/people', () => ({
  setClientRole: (...a: unknown[]) => setClientRole(...a),
}))
const requireOrgRole = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireOrgRole: (...a: unknown[]) => requireOrgRole(...a),
}))
let supported = true
vi.mock('~~/server/lib/reach', () => ({ canGiveReach: () => supported }))
vi.mock('~~/server/lib/org-membership-local', () => ({
  reachUnsupported: () => {
    throw Object.assign(new Error('no'), { statusCode: 400, data: { code: 'reach_unsupported' } })
  },
}))

type Handler = (e: unknown) => Promise<unknown>
const put = (await import('./[userId].put')).default as unknown as Handler
const remove = (await import('./[userId].delete')).default as unknown as Handler
const clientId = '00000000-0000-4000-8000-00000000000a'
const event = (over: Parameters<typeof fakeEvent>[0] = {}) =>
  fakeEvent({
    headers: {
      origin: 'https://studio.test',
      host: 'studio.test',
      'x-forwarded-proto': 'https',
    },
    params: { orgId: ORG.id, clientId, userId: 'u-2' },
    body: { role: 'editor' },
    ...over,
  })

beforeEach(() => {
  vi.clearAllMocks()
  supported = true
  requireOrgRole.mockResolvedValue({ role: 'owner' })
})

describe.each([
  ['PUT', put, 'editor'],
  ['DELETE', remove, null],
] as const)('%s /api/orgs/[orgId]/clients/[clientId]/members/[userId]', (_method, run, role) => {
  it('hands the team, the client, the person and the role on', async () => {
    await run(event())
    expect(requireOrgRole).toHaveBeenCalledWith(expect.anything(), ORG.id, 'owner')
    expect(setClientRole).toHaveBeenCalledExactlyOnceWith('DB', expect.anything(), {
      orgId: ORG.id,
      clientId,
      userId: 'u-2',
      role,
    })
  })

  it('🔴 does nothing for anybody but an owner, from another site, or for a bad address', async () => {
    requireOrgRole.mockRejectedValue(Object.assign(new Error('no'), { statusCode: 403 }))
    await expect(run(event())).rejects.toMatchObject({ statusCode: 403 })
    requireOrgRole.mockResolvedValue({ role: 'owner' })
    await expect(
      run(event({ headers: { origin: 'https://evil.test', host: 'studio.test' } })),
    ).rejects.toMatchObject({ statusCode: 403, data: { code: 'cross_origin' } })
    await expect(
      run(event({ params: { orgId: ORG.id, clientId: 'x', userId: 'u-2' } })),
    ).rejects.toMatchObject({ statusCode: 400 })
    expect(setClientRole).not.toHaveBeenCalled()
  })
})

describe('the role', () => {
  it.each(['owner', 'admin', '', null])('refuses %j', async (role) => {
    await expect(put(event({ body: { role } }))).rejects.toMatchObject({ statusCode: 400 })
    expect(setClientRole).not.toHaveBeenCalled()
  })

  it('cannot be given with a separate service, but still be taken away', async () => {
    supported = false
    await expect(put(event())).rejects.toMatchObject({ data: { code: 'reach_unsupported' } })
    expect(setClientRole).not.toHaveBeenCalled()
    await remove(event())
    expect(setClientRole).toHaveBeenCalledOnce()
  })
})
