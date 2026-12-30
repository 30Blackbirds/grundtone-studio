import { expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG, PROJECT } from '~~/tests/helpers/endpoint-fixtures'

const h3 = mockH3()
vi.stubGlobal('defineEventHandler', h3.defineEventHandler)
vi.stubGlobal('getRouterParam', h3.getRouterParam)
vi.stubGlobal('createError', h3.createError)
vi.stubGlobal('defineRouteMeta', () => {})
vi.mock('h3', () => mockH3())

const KEYS = [
  { id: 'live', keyType: 'publishable', environment: 'live' },
  { id: 'test', keyType: 'publishable', environment: 'test' },
  { id: 'build', keyType: 'secret', environment: 'test' },
]
let selected: object
vi.mock('~~/server/db', () => ({
  db: {
    select: (fields: object) => {
      selected = fields
      return { from: () => ({ where: () => ({ orderBy: async () => KEYS }) }) }
    },
  },
}))
let role: string
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: async () => ({ project: PROJECT, organization: ORG, role }),
}))

const handler = (await import('./api-keys.get')).default as unknown as (
  e: unknown,
) => Promise<{ id: string }[]>
const list = async (sub = 'user-1') => {
  const context = { auth: { sub, tenant: ORG.id } }
  return (await handler(fakeEvent({ params: { projectId: PROJECT.id }, context }))).map((k) => k.id)
}

it('an admin sees every key, an editor the test keys, and never the hash', async () => {
  role = 'admin'
  expect(await list()).toEqual(['live', 'test', 'build'])
  expect(Object.keys(selected)).not.toContain('keyHash')
  role = 'editor'
  expect(await list()).toEqual(['test'])
})

it('a key cannot list keys', async () => {
  role = 'editor'
  await expect(list('machine:k-1')).rejects.toMatchObject({ statusCode: 403 })
})
