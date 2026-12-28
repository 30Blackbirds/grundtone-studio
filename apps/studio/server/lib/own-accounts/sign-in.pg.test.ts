import { randomUUID } from 'node:crypto'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { eq, inArray } from 'drizzle-orm'
import { createError, createEvent, type H3Event } from 'h3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { insertOwnAccount } from '~~/tests/helpers/own-account'

// Sign in and out in AUTH_MODE=local, against a REAL Postgres: the real route,
// the real Better Auth library and the real auth middleware. No other service
// is configured, and any outgoing request fails the test.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}

type Handler = (event: H3Event) => Promise<unknown>
const ORIGIN = 'https://studio.example.com'
const PASSWORD = 'i-love-rock-n-roll'
const COOKIE = '__Host-studio_account_session'

let db: typeof import('~~/server/db').db
let schema: typeof import('~~/server/db/schema')
let sessions: typeof import('../oidc/sessions')
let middleware: Handler
let authRoute: Handler
const userIds: string[] = []
const outgoing = vi.fn(() => Promise.reject(new Error('no other service may be called')))

interface Sent {
  body?: unknown
  cookie?: string
  headers?: Record<string, string>
  address?: string
}

async function send(method: string, path: string, sent: Sent = {}) {
  const socket = new Socket()
  Object.defineProperty(socket, 'remoteAddress', { value: sent.address ?? randomAddress() })
  const req = new IncomingMessage(socket)
  req.method = method
  req.url = `/api/auth/${path}`
  req.headers = {
    host: 'studio.example.com',
    origin: ORIGIN,
    'content-type': 'application/json',
    ...(sent.cookie ? { cookie: `${COOKIE}=${sent.cookie}` } : {}),
    ...sent.headers,
  }
  Object.assign(req, { body: sent.body })
  const res = new ServerResponse(req)
  const event = createEvent(req, res)
  await middleware(event)
  const out = await authRoute(event).then(
    (body) => ({ status: 200, code: undefined as string | undefined, body }),
    (e: { statusCode?: number; data?: { code?: string } }) => ({
      status: e.statusCode ?? 500,
      code: e.data?.code,
      body: undefined as unknown,
    }),
  )
  const setCookie = [res.getHeader('set-cookie') ?? []].flat().map(String)
  const token = setCookie
    .map((c) => new RegExp(`^${COOKIE}=([^;]+)`).exec(c)?.[1])
    .find((v): v is string => Boolean(v))
  return { ...out, setCookie, token, retryAfter: res.getHeader('retry-after'), event }
}

let n = 0
/** A public address no other test has used, so the limits do not mix. */
const randomAddress = () => `203.0.${Math.floor(++n / 250)}.${(n % 250) + 1}`
const signIn = (email: string, password: string, sent: Sent = {}) =>
  send('POST', 'sign-in/email', { body: { email, password }, ...sent })

async function account(over: { emailVerified?: boolean } = {}) {
  const email = `joan-${randomUUID().slice(0, 8)}@example.com`
  const id = await insertOwnAccount(db, { email, password: PASSWORD, ...over })
  userIds.push(id)
  return { id, email }
}
const sessionsOf = (id: string) =>
  db.select().from(schema.appSession).where(eq(schema.appSession.userId, id))

// A password check is slow on purpose, and the limits take up to 60 of them.
const SLOW = { timeout: 60_000 }

describe.skipIf(!DATABASE_URL)('own accounts: sign in and out (real Postgres)', SLOW, () => {
  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('createError', createError)
    vi.stubGlobal('fetch', outgoing)
    vi.stubGlobal('$fetch', outgoing)
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    sessions = await import('../oidc/sessions')
    middleware = (await import('~~/server/middleware/auth')).default as unknown as Handler
    authRoute = (await import('~~/server/api/auth/[...]')).default as unknown as Handler
  })
  beforeEach(() => {
    vi.stubEnv('AUTH_MODE', 'local')
    vi.stubEnv('AUTHORIZER', 'local')
    vi.stubEnv('AUTH_SECRET', 'test-only-'.repeat(5))
    vi.stubEnv('NUXT_PUBLIC_APP_URL', ORIGIN)
    vi.stubEnv('AUTH_ISSUER', '')
    vi.stubEnv('AUTH_INTERNAL_URL', '')
    vi.stubEnv('OIDC_ISSUER', '')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    expect(outgoing).not.toHaveBeenCalled()
  })
  afterAll(async () => {
    vi.unstubAllGlobals()
    if (!db) return
    if (userIds.length) await db.delete(schema.appUser).where(inArray(schema.appUser.id, userIds))
    await db.$client.end()
  })

  it('the right password opens a Studio session, and the next request knows the person', async () => {
    const p = await account()
    const res = await signIn(p.email, PASSWORD)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ user: { id: p.id, email: p.email } })
    expect(res.setCookie).toHaveLength(1)
    expect(res.setCookie[0]).toMatch(/; HttpOnly/)
    expect(res.setCookie[0]).toMatch(/; Secure/)
    expect(res.setCookie[0]).toMatch(/; SameSite=Lax/)

    const next = await send('GET', 'get-session', { cookie: res.token! })
    expect(next.event.context.auth).toMatchObject({ sub: p.id, email: p.email })
    expect(next.body).toMatchObject({ user: { id: p.id, email: p.email, emailVerified: true } })
  })

  it('stores only a hash, and hands out no token in the body', async () => {
    const p = await account()
    const res = await signIn(p.email, PASSWORD)
    const rows = await sessionsOf(p.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.tokenHash).not.toBe(res.token)
    expect(JSON.stringify(res.body)).not.toContain('token')
    const [stored] = await db
      .select()
      .from(schema.localAccount)
      .where(eq(schema.localAccount.userId, p.id))
    expect(stored!.password).not.toContain(PASSWORD)
  })

  it('the address is matched whatever its case', async () => {
    const p = await account()
    expect((await signIn(` ${p.email.toUpperCase()} `, PASSWORD)).status).toBe(200)
  })

  it('a wrong password and an unknown address get the same answer, and no session', async () => {
    const p = await account()
    const wrong = await signIn(p.email, 'not-the-password')
    const unknown = await signIn(`nobody-${randomUUID()}@example.com`, PASSWORD)
    for (const r of [wrong, unknown]) {
      expect({ status: r.status, code: r.code }).toEqual({
        status: 401,
        code: 'invalid_credentials',
      })
      expect(r.setCookie).toEqual([])
    }
    expect(await sessionsOf(p.id)).toEqual([])
  })

  it('an unconfirmed address is refused, and only the right password learns why', async () => {
    const p = await account({ emailVerified: false })
    expect(await signIn(p.email, PASSWORD)).toMatchObject({ status: 403, code: 'email_unverified' })
    expect((await signIn(p.email, 'not-the-password')).code).toBe('invalid_credentials')
    expect(await sessionsOf(p.id)).toEqual([])
  })

  it('a disabled person cannot sign in, and an open session stops working', async () => {
    const p = await account()
    const { token } = await signIn(p.email, PASSWORD)
    await sessions.disableUser(db, p.id)
    expect(await signIn(p.email, PASSWORD)).toMatchObject({ status: 403, code: 'account_disabled' })
    expect(await sessionsOf(p.id)).toEqual([])
    const next = await send('GET', 'get-session', { cookie: token! })
    expect(next.event.context.auth).toBeUndefined()
    expect(next.body).toBeNull()
  })

  it('🔴 a company sign-in with the same address is another person, never joined', async () => {
    const own = await account()
    const other = randomUUID()
    userIds.push(other)
    await db.insert(schema.appUser).values({ id: other, email: own.email, emailVerified: true })
    expect((await signIn(own.email, PASSWORD)).body).toMatchObject({ user: { id: own.id } })

    // Someone who only has a company sign-in has no password here.
    const only = `lita-${randomUUID().slice(0, 8)}@example.com`
    const id = randomUUID()
    userIds.push(id)
    await db.insert(schema.appUser).values({ id, email: only, emailVerified: true })
    expect((await signIn(only, PASSWORD)).status).toBe(401)
  })

  it('signing out ends the session on the server', async () => {
    const p = await account()
    const { token } = await signIn(p.email, PASSWORD)
    expect((await send('POST', 'sign-out', { cookie: token! })).status).toBe(200)
    expect(await sessionsOf(p.id)).toEqual([])
    expect((await send('GET', 'get-session', { cookie: token! })).body).toBeNull()
  })

  it('signing in again replaces the session of the same browser', async () => {
    const p = await account()
    const first = await signIn(p.email, PASSWORD)
    const second = await signIn(p.email, PASSWORD, { cookie: first.token! })
    expect(second.token).not.toBe(first.token)
    expect(await sessionsOf(p.id)).toHaveLength(1)
  })

  it('another site cannot sign a browser in or out', async () => {
    const p = await account()
    const { token } = await signIn(p.email, PASSWORD)
    const headers = { origin: 'https://evil.example.net' }
    expect((await signIn(p.email, PASSWORD, { headers })).status).toBe(403)
    expect((await send('POST', 'sign-out', { cookie: token!, headers })).status).toBe(403)
    expect(await sessionsOf(p.id)).toHaveLength(1)
  })

  it('a body that is not an address and a password is a 400', async () => {
    for (const body of [null, {}, { email: 'x' }, { email: ['a@example.com'], password: 'x' }])
      expect((await send('POST', 'sign-in/email', { body })).status).toBe(400)
    expect((await signIn('a@example.com', 'x'.repeat(129))).status).toBe(400)
  })

  it('ten tries on one address, from anywhere, then 429, known or not', async () => {
    const p = await account()
    for (const email of [p.email, `nobody-${randomUUID()}@example.com`]) {
      for (let i = 0; i < 10; i++) expect((await signIn(email, 'wrong-password')).status).toBe(401)
      const blocked = await signIn(email.toUpperCase(), PASSWORD)
      expect(blocked).toMatchObject({ status: 429, code: 'too_many_attempts' })
      expect(Number(blocked.retryAfter)).toBeGreaterThan(0)
    }
    expect(await sessionsOf(p.id)).toEqual([])
  })

  it('a successful sign-in clears the count for that address', async () => {
    const p = await account()
    for (let i = 0; i < 9; i++) await signIn(p.email, 'wrong-password')
    expect((await signIn(p.email, PASSWORD)).status).toBe(200)
    expect((await signIn(p.email, 'wrong-password')).status).toBe(401)
  })

  it('one network address is limited across accounts, and cannot name another for itself', async () => {
    const address = randomAddress()
    const tries = await Promise.all(
      Array.from({ length: 61 }, (_, i) =>
        signIn(`nobody-${randomUUID()}@example.com`, 'wrong-password', {
          address,
          headers: { 'x-forwarded-for': `198.51.100.${i}` },
        }),
      ),
    )
    expect(tries.filter((r) => r.status === 429)).toHaveLength(1)
  }, 30_000)

  it('a failing database is a 503, and the address stays out of the log', async () => {
    const p = await account()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = new Error(`Failed query: select … params: ${p.email}`, {
      cause: { code: '57P01' },
    })
    const update = vi.spyOn(db, 'update').mockImplementation(() => {
      throw broken
    })
    const res = await signIn(p.email, PASSWORD)
    const logged = JSON.stringify(log.mock.calls)
    update.mockRestore()
    log.mockRestore()
    expect(res).toMatchObject({ status: 503, code: 'unavailable', token: undefined })
    expect(logged).toContain('57P01')
    expect(logged).not.toContain(p.email)
  })

  it('paths that are not built yet are refused, never sent on', async () => {
    for (const path of ['sign-up/email', 'sign-in/magic-link', 'request-password-reset'])
      expect((await send('POST', path, { body: {} })).status).toBe(501)
  })
})
