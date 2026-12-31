import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG, PROJECT, type FakeEvent } from '~~/tests/helpers/endpoint-fixtures'

const h3 = mockH3()
vi.stubGlobal('defineEventHandler', h3.defineEventHandler)
vi.stubGlobal('getRouterParam', h3.getRouterParam)
vi.stubGlobal('createError', h3.createError)
vi.stubGlobal('readBody', h3.readBody)
vi.stubGlobal('defineRouteMeta', () => {})
vi.mock('h3', () => mockH3())

const KEY_ID = '00000000-0000-4000-8000-0000000000b1'
interface Stored {
  id: string
  name: string | null
  keyPrefix: string
  keyHash: string
  keyType: string
  appKind: string
  environment: string
  allowedOrigins: string[]
  revokedAt: Date | null
}
let stored: Stored | null
const cleared: unknown[] = []

vi.mock('~~/server/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => (stored ? [stored] : []) }) }),
    update: () => ({
      set: (values: object) => ({
        where: () => ({
          // The stopped-key leg is the real `isNull(revokedAt)` of the update.
          returning: async () => {
            if (!stored || stored.revokedAt) return []
            stored = { ...stored, ...values }
            const { keyHash: _secret, ...rest } = stored
            return [rest]
          },
        }),
      }),
    }),
  },
}))
vi.mock('~~/server/lib/served', () => ({ clearKey: (...a: unknown[]) => cleared.push(a) }))

let role: string
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: async () => ({
    project: PROJECT,
    organization: ORG,
    role,
    userId: 'user-1',
  }),
}))

const auditEvents: Array<Record<string, unknown>> = []
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: async (_e: unknown, payload: Record<string, unknown>) => {
    auditEvents.push(payload)
  },
}))

const handler = (await import('./[keyId].patch')).default as unknown as (
  e: unknown,
) => Promise<Record<string, unknown>>
const change = (body: object, context?: FakeEvent['context']) =>
  handler(
    fakeEvent({
      params: { projectId: PROJECT.id, keyId: KEY_ID },
      body,
      ...(context ? { context } : {}),
    }),
  )

beforeEach(() => {
  role = 'admin'
  cleared.length = 0
  auditEvents.length = 0
  stored = {
    id: KEY_ID,
    name: null,
    keyPrefix: 'pk_live_abcd',
    keyHash: 'hash-1',
    keyType: 'publishable',
    appKind: 'vue',
    environment: 'live',
    allowedOrigins: ['acme.com'],
    revokedAt: null,
  }
})

describe('changing a key', () => {
  it('gives an old key a name, and the key itself stays', async () => {
    const res = await change({ name: ' Black Dog shop ' })
    expect(res).toMatchObject({ name: 'Black Dog shop', keyPrefix: 'pk_live_abcd' })
    expect(res).not.toHaveProperty('keyHash')
    expect(stored).toMatchObject({ keyHash: 'hash-1', allowedOrigins: ['acme.com'] })
    expect(auditEvents).toEqual([
      expect.objectContaining({
        action: 'api_key.updated',
        targetId: KEY_ID,
        targetLabel: 'Black Dog shop, pk_live_abcd (Main)',
        before: { name: null },
        after: { name: 'Black Dog shop' },
      }),
    ])
    // Only the domains are remembered for a key, so nothing has to be fetched again.
    expect(cleared).toEqual([])
  })

  it('new domains count from the next request, and the old ones are in the activity', async () => {
    await change({ allowedOrigins: ['acme.com', 'acme.dk'] })
    expect(cleared).toHaveLength(1)
    expect(cleared[0]).toMatchObject([PROJECT.id, { keyHash: 'hash-1' }])
    expect(auditEvents[0]).toMatchObject({
      before: { allowedOrigins: ['acme.com'] },
      after: { allowedOrigins: ['acme.com', 'acme.dk'] },
    })
  })

  it('a new kind is in the activity, and what the app gets is the same', async () => {
    await expect(change({ appKind: 'react' })).resolves.toMatchObject({ appKind: 'react' })
    expect(stored).toMatchObject({ name: null, allowedOrigins: ['acme.com'] })
    expect(auditEvents[0]).toMatchObject({
      before: { appKind: 'vue' },
      after: { appKind: 'react' },
    })
    expect(auditEvents[0]!.after).toEqual({ appKind: 'react' })
    expect(cleared).toEqual([])
  })

  it('writes nothing in the activity when nothing changed', async () => {
    await change({ appKind: 'vue', allowedOrigins: ['acme.com'] })
    expect(auditEvents).toEqual([])
    expect(cleared).toEqual([])
  })

  it.each([
    {},
    { name: '  ' },
    { name: 'x'.repeat(61) },
    { appKind: 'wordpress' },
    { allowedOrigins: Array.from({ length: 21 }, (_, i) => `a${i}.dk`) },
  ])('refuses %o', async (body) => {
    await expect(change(body)).rejects.toMatchObject({ statusCode: 400 })
    expect(auditEvents).toEqual([])
  })

  it('a server key has a name but no domains and no kind', async () => {
    stored = { ...stored!, keyType: 'secret', allowedOrigins: [] }
    await expect(change({ allowedOrigins: ['acme.com'] })).rejects.toMatchObject({
      statusCode: 400,
    })
    await expect(change({ appKind: 'vue' })).rejects.toMatchObject({ statusCode: 400 })
    await expect(change({ name: 'Build' })).resolves.toMatchObject({ name: 'Build' })
  })

  it('404s for a stopped key and for one of another brand', async () => {
    stored = { ...stored!, revokedAt: new Date() }
    await expect(change({ name: 'Build' })).rejects.toMatchObject({ statusCode: 404 })
    stored = null
    await expect(change({ name: 'Build' })).rejects.toMatchObject({ statusCode: 404 })
    expect(auditEvents).toEqual([])
  })

  it('an editor changes test keys only, and a key changes none', async () => {
    role = 'editor'
    await expect(change({ name: 'Build' })).rejects.toMatchObject({ statusCode: 403 })
    stored = { ...stored!, environment: 'test' }
    await expect(change({ name: 'Build' })).resolves.toMatchObject({ name: 'Build' })
    const machine = { auth: { sub: 'machine:k-1', tenant: ORG.id } }
    await expect(change({ name: 'Other' }, machine)).rejects.toMatchObject({ statusCode: 403 })
  })
})
