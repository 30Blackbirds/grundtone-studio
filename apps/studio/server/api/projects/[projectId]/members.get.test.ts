import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, PROJECT } from '~~/tests/helpers/endpoint-fixtures'

// Who sees which of the people on a brand.

vi.stubGlobal('defineRouteMeta', () => {})
vi.mock('h3', () => mockH3())
vi.mock('~~/server/db', () => ({
  db: {
    select: () => ({
      from: () => ({ where: () => ({ orderBy: async () => [{ email: 'new@example.com' }] }) }),
    }),
  },
}))
let team: string | null
let role: string
vi.mock('~~/server/lib/project-access', () => ({
  orgRoleOf: async () => team,
  requireProjectAccess: async () => ({ project: { ...PROJECT, clientId: 'c-1' }, role }),
}))
const person = (userId: string, over: object) => ({
  userId,
  name: userId,
  email: `${userId}@example.com`,
  disabled: false,
  role: null,
  clients: [],
  brands: [],
  ...over,
})
vi.mock('~~/server/lib/people', async (original) => ({
  roleOn: (await original<typeof import('~~/server/lib/people')>()).roleOn,
  everyone: async () => [
    person('boss', { role: 'owner' }),
    person('of-client', { clients: [{ id: 'c-1', name: 'C', role: 'editor' }] }),
    person('of-brand', { brands: [{ id: PROJECT.id, name: 'B', role: 'owner' }] }),
    person('elsewhere', { clients: [{ id: 'c-2', name: 'D', role: 'editor' }] }),
  ],
}))

const handler = (await import('./members.get')).default as unknown as (
  e: unknown,
) => Promise<{ people: { userId: string; source: string }[]; pending: unknown[] }>
const get = () => handler(fakeEvent({ params: { projectId: PROJECT.id } }))

beforeEach(() => {
  team = 'owner'
  role = 'owner'
})

describe('GET /api/projects/[projectId]/members', () => {
  it('lists everyone who can open the brand, and why', async () => {
    const { people, pending } = await get()
    expect(people.map((p) => [p.userId, p.source])).toEqual([
      ['boss', 'team'],
      ['of-client', 'client'],
      ['of-brand', 'brand'],
    ])
    expect(pending).toHaveLength(1)
  })

  it('gives a viewer of the team no invited addresses', async () => {
    team = role = 'viewer'
    expect((await get()).people).toHaveLength(3)
    expect((await get()).pending).toEqual([])
  })

  it('🔴 shows an owner of the brand outside the team nobody from the team', async () => {
    team = null
    expect((await get()).people.map((p) => p.userId)).toEqual(['of-client', 'of-brand'])
  })

  it('🔴 refuses others outside the team', async () => {
    team = null
    role = 'editor'
    await expect(get()).rejects.toMatchObject({ statusCode: 403 })
  })
})
