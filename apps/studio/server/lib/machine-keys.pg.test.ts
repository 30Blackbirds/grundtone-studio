import { randomUUID } from 'node:crypto'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { eq, inArray } from 'drizzle-orm'
import { createError, createEvent, type H3Event } from 'h3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Machine keys in a Studio that runs alone (AUTHORIZER=local), against a REAL
// Postgres: a real key, the real auth middleware, the guards the routes call.
// Every outgoing call fails the test, so what passes here needs no other service.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}

type Db = typeof import('~~/server/db').db
let db: Db
let schema: typeof import('~~/server/db/schema')
let keys: typeof import('./api-keys')
let access: typeof import('./project-access')
let authz: typeof import('./authorizer')
let middleware: (event: H3Event) => Promise<void>

const org = `mk-${randomUUID()}`
const otherOrg = `mk-${randomUUID()}`
const outgoing = vi.fn((url: unknown) => Promise.reject(new Error(`outgoing call to ${url}`)))

async function request(bearer: string): Promise<H3Event> {
  const req = new IncomingMessage(new Socket())
  req.headers = { authorization: `Bearer ${bearer}` }
  const event = createEvent(req, new ServerResponse(req))
  await middleware(event)
  return event
}

async function status(p: Promise<unknown>): Promise<number | 'ok'> {
  return p.then(
    () => 'ok' as const,
    (e: { statusCode?: number }) => e.statusCode ?? 500,
  )
}

async function newProject(organizationId: string): Promise<string> {
  const [row] = await db
    .insert(schema.project)
    .values({ organizationId, slug: `p-${randomUUID()}`, name: 'mk' })
    .returning({ id: schema.project.id })
  return row!.id
}

async function newKey(
  keyType: 'secret' | 'publishable' | 'provisioning',
  scope: { projectId: string } | { organizationId: string },
  rateLimit = 1000,
): Promise<{ id: string; plaintext: string }> {
  const k = keys.generateApiKey('live', keyType)
  const [row] = await db
    .insert(schema.apiKey)
    .values({
      ...scope,
      keyHash: k.hash,
      keyPrefix: k.prefix,
      keyType,
      rateLimit,
      createdBy: 'owner',
    })
    .returning({ id: schema.apiKey.id })
  return { id: row!.id, plaintext: k.plaintext }
}

const revoke = (id: string) =>
  db.update(schema.apiKey).set({ revokedAt: new Date() }).where(eq(schema.apiKey.id, id))

describe.skipIf(!DATABASE_URL)('machine keys with no other service (real Postgres)', () => {
  let own: string
  let sibling: string
  let foreign: string

  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('createError', createError)
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    keys = await import('./api-keys')
    access = await import('./project-access')
    authz = await import('./authorizer')
    middleware = (await import('~~/server/middleware/auth')).default as unknown as typeof middleware
    own = await newProject(org)
    sibling = await newProject(org)
    foreign = await newProject(otherOrg)
  })

  beforeEach(() => {
    outgoing.mockClear()
    vi.stubGlobal('$fetch', outgoing)
    vi.stubGlobal('fetch', outgoing)
    vi.stubEnv('AUTH_MODE', 'oidc')
    vi.stubEnv('AUTHORIZER', 'local')
    vi.stubEnv('OIDC_ISSUER', 'https://idp.example.com')
    vi.stubEnv('OIDC_CLIENT_ID', 'studio')
    vi.stubEnv('NUXT_PUBLIC_APP_URL', 'https://studio.example.com')
    // An address IS set: the keys must not use it, not merely fail to find it.
    vi.stubEnv('AUTH_INTERNAL_URL', 'http://auth.invalid')
    vi.stubEnv('MACHINE_TOKEN_SERVICE_SECRET', 'test-secret')
  })
  afterEach(() => {
    expect(outgoing).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })

  afterAll(async () => {
    vi.unstubAllGlobals()
    if (!db) return
    await db.delete(schema.apiKey).where(inArray(schema.apiKey.organizationId, [org, otherOrg]))
    await db.delete(schema.project).where(inArray(schema.project.organizationId, [org, otherOrg]))
    await db.$client.end()
  })

  async function grantedSecretKey() {
    const key = await newKey('secret', { projectId: own })
    await authz.grantMachineProjectRole({ context: {} } as never, own, key.id, 'editor')
    return key
  }

  it('a secret key edits its own project', async () => {
    const key = await grantedSecretKey()
    const ev = await request(key.plaintext)
    expect(ev.context.auth).toEqual({ sub: `machine:${key.id}`, tenant: org })
    expect((await access.requireProjectAccess(ev, own, 'editor')).role).toBe('editor')
  })

  it('🔴 a secret key gets no admin, no other project and no org role', async () => {
    const ev = await request((await grantedSecretKey()).plaintext)
    expect(await status(access.requireProjectAccess(ev, own, 'admin'))).toBe(403)
    expect(await status(access.requireProjectAccess(ev, sibling, 'viewer'))).toBe(403)
    expect(await status(access.requireProjectAccess(ev, foreign, 'viewer'))).toBe(403)
    expect(await status(access.requireOrgRole(ev, org, 'billing'))).toBe(403)
  })

  it('🔴 a key without its grant opens nothing, so the grant is what decides', async () => {
    const ev = await request((await newKey('secret', { projectId: own })).plaintext)
    expect(await status(access.requireProjectAccess(ev, own, 'viewer'))).toBe(403)
  })

  it('🔴 a revoked key is refused on the next request', async () => {
    const key = await grantedSecretKey()
    expect((await request(key.plaintext)).context.auth).toBeDefined()
    await revoke(key.id)
    const ev = await request(key.plaintext)
    expect(ev.context.auth).toBeUndefined()
    expect(await status(access.requireProjectAccess(ev, own, 'viewer'))).toBe(401)
  })

  it('🔴 a secret key is stopped at its own limit', async () => {
    const key = await newKey('secret', { projectId: own }, 2)
    await request(key.plaintext)
    await request(key.plaintext)
    expect(await status(request(key.plaintext))).toBe(429)
    // Another key is not affected.
    expect((await request((await grantedSecretKey()).plaintext)).context.auth).toBeDefined()
  })

  it('🔴 a secret key does not read who the members are', async () => {
    vi.stubGlobal('defineRouteMeta', () => {})
    vi.stubGlobal('getRouterParam', () => own)
    const members = (await import('~~/server/api/projects/[projectId]/members.get'))
      .default as unknown as (e: H3Event) => Promise<unknown>
    const ev = await request((await grantedSecretKey()).plaintext)
    expect(await status(access.requireProjectAccess(ev, own, 'viewer'))).toBe('ok')
    expect(await status(members(ev))).toBe(403)
  })

  it('🔴 an unknown key and a publishable key are not actors', async () => {
    const pk = await newKey('publishable', { projectId: own })
    for (const bearer of [keys.generateApiKey('live', 'secret').plaintext, pk.plaintext]) {
      expect((await request(bearer)).context.auth).toBeUndefined()
    }
  })

  it('a provisioning key edits what it was granted and nothing else in its org', async () => {
    const key = await newKey('provisioning', { organizationId: org })
    const created = await newProject(org)
    await authz.grantMachineProjectRole({ context: {} } as never, created, key.id, 'editor')
    const ev = await request(key.plaintext)
    expect(ev.context.provisioning).toEqual({ keyId: key.id, organizationId: org })
    expect(await status(access.requireProjectAccess(ev, created, 'editor'))).toBe('ok')
    expect(await status(access.requireProjectAccess(ev, created, 'admin'))).toBe(403)
    expect(await status(access.requireProjectAccess(ev, own, 'viewer'))).toBe(403)

    await revoke(key.id)
    const next = await request(key.plaintext)
    expect(next.context.provisioning).toBeUndefined()
    expect(next.context.auth).toBeUndefined()
  })
})
