import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG, PROJECT, type FakeEvent } from '~~/tests/helpers/endpoint-fixtures'

const h3 = mockH3()
vi.stubGlobal('defineEventHandler', h3.defineEventHandler)
vi.stubGlobal('getRouterParam', h3.getRouterParam)
vi.stubGlobal('createError', h3.createError)
vi.stubGlobal('defineRouteMeta', () => {})
const headers: Record<string, unknown> = {}
vi.stubGlobal('setHeader', (_e: unknown, name: string, value: unknown) => (headers[name] = value))
vi.mock('h3', () => mockH3())

let stored: Record<string, unknown> | null
vi.mock('~~/server/db', () => ({
  db: { select: () => ({ from: () => ({ where: async () => (stored ? [stored] : []) }) }) },
}))
let role: string
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: async () => ({
    project: PROJECT,
    organization: ORG,
    role,
    userId: 'user-1',
  }),
}))

const KEY_ID = '00000000-0000-4000-8000-0000000000b1'
const handler = (await import('./activity.get')).default as unknown as (e: unknown) => unknown
const read = (context?: FakeEvent['context']) =>
  handler(fakeEvent({ params: { projectId: PROJECT.id, keyId: KEY_ID }, context }))

const at = new Date('2026-12-30T10:00:00Z')
beforeEach(() => {
  role = 'editor'
  stored = {
    id: KEY_ID,
    keyType: 'publishable',
    environment: 'test',
    keyHash: 'hash',
    lastUsedAt: at,
    lastDomain: 'acme.com',
    lastRefused: true,
    revokedAt: null,
  }
})

describe('GET …/api-keys/{keyId}/activity', () => {
  it('says when, from where and whether it was refused, and nothing else about the key', async () => {
    expect(await read()).toEqual({ lastUsedAt: at, domain: 'acme.com', refused: true })
    expect(headers['Cache-Control']).toBe('no-store')
  })

  it('an editor reads test keys only; an admin all of them', async () => {
    stored = { ...stored, environment: 'live', lastDomain: null, lastRefused: false }
    await expect(read()).rejects.toMatchObject({ statusCode: 403 })
    role = 'admin'
    expect(await read()).toEqual({ lastUsedAt: at, domain: null, refused: false })
  })

  it('a key that is stopped or not there is not found', async () => {
    stored = { ...stored, revokedAt: at }
    await expect(read()).rejects.toMatchObject({ statusCode: 404 })
    stored = null
    await expect(read()).rejects.toMatchObject({ statusCode: 404 })
  })
})
