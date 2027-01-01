import { randomUUID } from 'node:crypto'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { eq, inArray } from 'drizzle-orm'
import { createError, createEvent, type H3Event } from 'h3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Project invitations in AUTH_MODE=oidc, against a REAL Postgres: a real session
// cookie, the real auth middleware and the real accept and decline handlers.
// The rule is the one organisation invitations follow: an address the identity
// provider has not confirmed never matches an invitation.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}

type Handler = (event: H3Event) => Promise<unknown>
let db: typeof import('~~/server/db').db
let schema: typeof import('~~/server/db/schema')
let sessions: typeof import('./oidc/sessions')
let middleware: Handler
let accept: Handler
let decline: Handler

const org = `inv-${randomUUID()}`
const userIds: string[] = []

async function outcome(p: Promise<unknown>) {
  return p.then(
    () => 'ok' as const,
    (e: { statusCode?: number; data?: { code?: string } }) => ({
      status: e.statusCode,
      code: e.data?.code,
    }),
  )
}

describe.skipIf(!DATABASE_URL)('project invitations in oidc mode (real Postgres)', () => {
  let projectId: string

  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('defineRouteMeta', () => {})
    vi.stubGlobal('createError', createError)
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    sessions = await import('./oidc/sessions')
    const load = async (m: Promise<{ default: unknown }>) => (await m).default as Handler
    middleware = await load(import('~~/server/middleware/auth'))
    accept = await load(import('~~/server/api/invitations/project/[invitationId]/accept.post'))
    decline = await load(import('~~/server/api/invitations/project/[invitationId]/decline.post'))
    const [row] = await db
      .insert(schema.project)
      .values({ organizationId: org, slug: `p-${randomUUID()}`, name: 'inv' })
      .returning({ id: schema.project.id })
    projectId = row!.id
  })

  beforeEach(() => {
    vi.stubEnv('AUTH_MODE', 'oidc')
    vi.stubEnv('AUTHORIZER', 'local')
    vi.stubEnv('OIDC_ISSUER', 'https://idp.example.com')
    vi.stubEnv('OIDC_CLIENT_ID', 'studio')
    vi.stubEnv('NUXT_PUBLIC_APP_URL', 'https://studio.example.com')
  })
  afterEach(() => vi.unstubAllEnvs())

  afterAll(async () => {
    vi.unstubAllGlobals()
    if (!db) return
    await db.delete(schema.auditLog).where(eq(schema.auditLog.organizationId, org))
    await db.delete(schema.project).where(eq(schema.project.organizationId, org))
    if (userIds.length) await db.delete(schema.appUser).where(inArray(schema.appUser.id, userIds))
    await db.$client.end()
  })

  /** An invitation to an address, and a signed-in person who holds that address. */
  async function invited(emailVerified: boolean) {
    const id = randomUUID()
    const email = `inv-${id.slice(0, 8)}@example.com`
    userIds.push(id)
    await db.insert(schema.appUser).values({ id, email, emailVerified })
    await db
      .insert(schema.userIdentity)
      .values({ issuer: process.env.OIDC_ISSUER!, subject: id, userId: id })
    const { token } = await sessions.createSession(
      db,
      { sessionMaxMs: 60 * 60 * 1000 },
      { userId: id, idToken: null },
    )
    const [invite] = await db
      .insert(schema.projectInvitation)
      .values({
        projectId,
        email,
        role: 'owner',
        invitedBy: 'owner',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      })
      .returning({ id: schema.projectInvitation.id })

    const call = async (handler: Handler) => {
      const req = new IncomingMessage(new Socket())
      req.headers = { cookie: `__Host-studio_session=${token}` }
      const event = createEvent(req, new ServerResponse(req))
      event.context.params = { invitationId: invite!.id }
      await middleware(event)
      expect(event.context.auth?.sub).toBe(id)
      return outcome(handler(event))
    }
    const state = async () => {
      const [i] = await db
        .select({ status: schema.projectInvitation.status })
        .from(schema.projectInvitation)
        .where(eq(schema.projectInvitation.id, invite!.id))
      const roles = await db
        .select({ role: schema.projectMember.role })
        .from(schema.projectMember)
        .where(eq(schema.projectMember.userId, id))
      return { status: i!.status, roles: roles.map((r) => r.role) }
    }
    return { call, state }
  }

  const REFUSED = { status: 403, code: 'email_unverified' }

  it('🔴 an unconfirmed address can neither accept nor decline, and nothing changes', async () => {
    const p = await invited(false)
    expect(await p.call(accept)).toEqual(REFUSED)
    expect(await p.call(decline)).toEqual(REFUSED)
    expect(await p.state()).toEqual({ status: 'pending', roles: [] })
  })

  it('a confirmed address accepts and gets the invited role', async () => {
    const p = await invited(true)
    expect(await p.call(accept)).toBe('ok')
    expect(await p.state()).toEqual({ status: 'accepted', roles: ['owner'] })
  })

  it('🔴 accepted twice at once: one gets in, the other is told it is used', async () => {
    const p = await invited(true)
    const both = await Promise.all([p.call(accept), p.call(accept)])
    expect(both.filter((r) => r === 'ok')).toHaveLength(1)
    expect(both).toContainEqual(expect.objectContaining({ status: 409 }))
    expect(await p.state()).toEqual({ status: 'accepted', roles: ['owner'] })
  })

  it('a confirmed address declines', async () => {
    const p = await invited(true)
    expect(await p.call(decline)).toBe('ok')
    expect(await p.state()).toEqual({ status: 'declined', roles: [] })
  })

  it('OIDC_REQUIRE_EMAIL_VERIFIED=false accepts an unconfirmed address, as the README says', async () => {
    vi.stubEnv('OIDC_REQUIRE_EMAIL_VERIFIED', 'false')
    const p = await invited(false)
    expect(await p.call(accept)).toBe('ok')
  })
})
