import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG } from '~~/tests/helpers/endpoint-fixtures'

// Who sees which people, and what of them. The lists themselves: lib/reach.pg.test.ts.

vi.mock('h3', () => mockH3())
vi.mock('~~/server/db', () => ({ db: 'DB' }))
let role: string | null
vi.mock('~~/server/lib/project-access', () => ({
  orgRoleHelpers: { canManageOrgMembers: (r: string) => r === 'owner' },
  requireOrgRole: async (_e: unknown, _org: string, min: string) => {
    const ranks = ['viewer', 'editor', 'owner']
    if (!role || ranks.indexOf(role) < ranks.indexOf(min)) {
      throw Object.assign(new Error('no'), { statusCode: 403 })
    }
    return { role }
  },
}))
vi.mock('~~/server/lib/reach', () => ({ canGiveReach: () => true }))
const invitationsOf = vi.fn()
const liveKeysOf = vi.fn()
vi.mock('~~/server/lib/people', () => ({
  everyone: async () => [
    { userId: 'user-1', name: 'Bo' },
    { userId: 'user-2', name: 'Gry' },
  ],
  pageOf: (people: unknown[], q: string, page: number) => ({ people, q, page }),
  brandsOf: async () => [{ name: 'Alpha' }],
  rolesWereRenamed: async () => true,
  invitationsOf: (...a: unknown[]) => invitationsOf(...a),
  liveKeysOf: (...a: unknown[]) => liveKeysOf(...a),
}))

type Handler = (e: unknown) => Promise<Record<string, unknown>>
const list = (await import('./index.get')).default as unknown as Handler
const one = (await import('./[userId].get')).default as unknown as Handler
const people = (query: Record<string, string> = {}, sub = 'user-1') =>
  list(fakeEvent({ params: { orgId: ORG.id }, query, context: { auth: { sub, tenant: ORG.id } } }))
const person = (userId: string, sub = 'user-1') =>
  one(
    fakeEvent({
      params: { orgId: ORG.id, userId },
      context: { auth: { sub, tenant: ORG.id } },
    }),
  )

beforeEach(() => {
  vi.clearAllMocks()
  role = 'owner'
  invitationsOf.mockResolvedValue([{ email: 'new@example.com' }])
  liveKeysOf.mockResolvedValue([{ name: 'Website' }])
})

describe('GET /api/orgs/[orgId]/people', () => {
  it('gives an owner the invitations and the note about the roles', async () => {
    expect(await people({ q: ' bo ', page: '2' })).toMatchObject({
      q: 'bo',
      page: 2,
      invitations: [{ email: 'new@example.com' }],
      rolesRenamed: true,
      canGiveReach: true,
    })
  })

  it.each(['viewer', 'editor'])('🔴 gives %s the people, and no invited addresses', async (r) => {
    role = r
    const answer = await people()
    expect(answer.people).toHaveLength(2)
    expect(answer).toMatchObject({ invitations: null, rolesRenamed: false })
    expect(invitationsOf).not.toHaveBeenCalled()
  })

  it('🔴 refuses those without a role in the team, and keys', async () => {
    role = null
    await expect(people()).rejects.toMatchObject({ statusCode: 403 })
    role = 'owner'
    await expect(people({}, 'machine:k-1')).rejects.toMatchObject({ statusCode: 403 })
  })

  it.each<Record<string, string>>([{ page: '0' }, { page: 'x' }, { q: 'x'.repeat(201) }])(
    'refuses %j',
    async (query) => {
      await expect(people(query)).rejects.toMatchObject({ statusCode: 400 })
    },
  )
})

describe('GET /api/orgs/[orgId]/people/[userId]', () => {
  it('gives an owner anyone, with the keys they made', async () => {
    expect(await person('user-2')).toMatchObject({
      name: 'Gry',
      brands: [{ name: 'Alpha' }],
      liveKeys: [{ name: 'Website' }],
    })
    await expect(person('stranger')).rejects.toMatchObject({ statusCode: 404 })
  })

  it('🔴 gives others only themselves, and no list of keys', async () => {
    role = 'editor'
    expect(await person('user-1')).toMatchObject({ name: 'Bo', liveKeys: [] })
    expect(liveKeysOf).not.toHaveBeenCalled()
    await expect(person('user-2')).rejects.toMatchObject({ statusCode: 403 })
  })
})
