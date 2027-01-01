import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG, PROJECT } from '~~/tests/helpers/endpoint-fixtures'

// Who may give a brand to someone in the team. What is stored: lib/reach.pg.test.ts.

vi.mock('h3', () => mockH3())
for (const [name, value] of Object.entries(mockH3())) vi.stubGlobal(name, value)
vi.mock('~~/server/db', () => ({ db: 'DB' }))
const setBrandRole = vi.fn()
vi.mock('~~/server/lib/people', () => ({
  setBrandRole: (...a: unknown[]) => setBrandRole(...a),
}))
const requireProjectAccess = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: (...a: unknown[]) => requireProjectAccess(...a),
}))

const put = (await import('./[userId].put')).default as unknown as (e: unknown) => Promise<unknown>
const event = (over: Parameters<typeof fakeEvent>[0] = {}) =>
  fakeEvent({
    headers: {
      origin: 'https://studio.test',
      host: 'studio.test',
      'x-forwarded-proto': 'https',
    },
    params: { projectId: PROJECT.id, userId: 'u-2' },
    body: { role: 'owner' },
    ...over,
  })

beforeEach(() => {
  vi.clearAllMocks()
  requireProjectAccess.mockResolvedValue({ project: PROJECT, role: 'owner' })
})

describe('PUT /api/projects/[projectId]/members/[userId]', () => {
  it('gives the role in the team of the brand', async () => {
    await expect(put(event())).resolves.toEqual({ role: 'owner' })
    expect(requireProjectAccess).toHaveBeenCalledWith(expect.anything(), PROJECT.id, 'owner')
    expect(setBrandRole).toHaveBeenCalledExactlyOnceWith('DB', expect.anything(), {
      orgId: ORG.id,
      brand: PROJECT,
      userId: 'u-2',
      role: 'owner',
    })
  })

  it('🔴 does nothing for anybody but an owner, a key, another site, or a role nobody knows', async () => {
    await expect(put(event({ body: { role: 'admin' } }))).rejects.toMatchObject({ statusCode: 400 })
    await expect(
      put(event({ headers: { origin: 'https://evil.test', host: 'studio.test' } })),
    ).rejects.toMatchObject({ statusCode: 403 })
    await expect(
      put(event({ context: { auth: { sub: 'machine:k-1', tenant: ORG.id } } })),
    ).rejects.toMatchObject({ statusCode: 403 })
    requireProjectAccess.mockRejectedValue(Object.assign(new Error('no'), { statusCode: 403 }))
    await expect(put(event())).rejects.toMatchObject({ statusCode: 403 })
    expect(setBrandRole).not.toHaveBeenCalled()
  })
})
