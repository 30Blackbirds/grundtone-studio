import { randomUUID } from 'node:crypto'
import { eq, inArray, sql, type SQL } from 'drizzle-orm'
import { createError, getRequestHeader, getRequestIP } from 'h3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { insertOwnAccount } from '~~/tests/helpers/own-account'
import { ORIGIN, send, stubOwnAccountsEnv, type Sent } from '~~/tests/helpers/own-accounts-route'
import type { SendEmailArgs } from '../email'

// What people do on the account page, against a REAL Postgres and the real
// routes. Only the mail server is replaced.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}

const mails: SendEmailArgs[] = []
const deliver = vi.hoisted(() => vi.fn())
vi.mock('../email', async (original) => ({
  ...(await original<typeof import('../email')>()),
  email: { send: deliver },
}))

const PASSWORD = 'i-love-rock-n-roll'
const NEW_PASSWORD = 'bad-reputation-again'
const LAPTOP = 'Mozilla/5.0 (Macintosh) Firefox/140.0'

let db: typeof import('~~/server/db').db
let schema: typeof import('~~/server/db/schema')
let sessions: typeof import('../oidc/sessions')
const userIds: string[] = []
const orgIds: string[] = []
const routes: Record<string, unknown> = {}

async function account(name = 'Joan Jett') {
  const email = `joan-${randomUUID().slice(0, 8)}@example.com`
  const id = await insertOwnAccount(db, { email, password: PASSWORD, name })
  userIds.push(id)
  return { id, email, cookie: await signedIn(email) }
}
const signIn = (email: string, password = PASSWORD, headers = {}) =>
  send('POST', 'sign-in/email', { body: { email, password }, headers })
const signedIn = async (email: string, headers = {}) =>
  (await signIn(email, PASSWORD, headers)).token!
const whoIs = async (cookie: string) =>
  ((await send('GET', 'get-session', { cookie })).body as { user: Record<string, unknown> } | null)
    ?.user
const post = (path: string, cookie: string | undefined, body: object, more: Sent = {}) =>
  send('POST', path, { cookie, body, ...more })
const call = (method: string, name: string, cookie?: string, more: Sent = {}) =>
  send(method, `/api/account/${name}`, { cookie, route: routes[`${method} ${name}`], ...more })

async function org(...members: [string, string][]) {
  const id = randomUUID()
  orgIds.push(id)
  await db.insert(schema.organization).values({ id, name: 'Sort Sol', slug: id })
  for (const [userId, role] of members)
    await db.insert(schema.orgMember).values({ organizationId: id, userId, role })
  return id
}
const membersOf = (id: string) =>
  db.select().from(schema.orgMember).where(eq(schema.orgMember.organizationId, id))
const logOf = (id: string) =>
  db.select().from(schema.auditLog).where(eq(schema.auditLog.organizationId, id))
const personExists = async (id: string) =>
  (await db.select().from(schema.appUser).where(eq(schema.appUser.id, id))).length === 1

const sentTo = (email: string) => mails.filter((m) => m.to === email)
/** The token in the newest e-mail to an address. */
async function tokenFor(email: string) {
  await vi.waitFor(() => expect(sentTo(email)).not.toHaveLength(0))
  const url = new URL(/https?:\S+/.exec(sentTo(email).at(-1)!.text)![0])
  expect(url.origin + url.pathname).toBe(`${ORIGIN}/change-email`)
  return new URLSearchParams(url.hash.slice(1)).get('token')!
}
const listed = async (cookie: string) =>
  ((await call('GET', 'sessions', cookie)).body as { sessions: SessionRow[] }).sessions
type SessionRow = { id: string; current: boolean; userAgent: string | null }

const SLOW = { timeout: 60_000 }

describe.skipIf(!DATABASE_URL)('own accounts: the account page (real Postgres)', SLOW, () => {
  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('defineRouteMeta', () => {})
    vi.stubGlobal('createError', createError)
    vi.stubGlobal('getRequestIP', getRequestIP)
    vi.stubGlobal('getRequestHeader', getRequestHeader)
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    sessions = await import('../oidc/sessions')
    const load = async (key: string, file: Promise<{ default: unknown }>) =>
      void (routes[key] = (await file).default)
    await load('GET sessions', import('~~/server/api/account/sessions/index.get'))
    await load('DELETE sessions', import('~~/server/api/account/sessions/index.delete'))
    await load('DELETE session', import('~~/server/api/account/sessions/[sessionId].delete'))
    await load('GET email-change', import('~~/server/api/account/email-change.get'))
    await load('DELETE email-change', import('~~/server/api/account/email-change.delete'))
    await load('GET export', import('~~/server/api/account/export.get'))
  })
  beforeEach(() => {
    stubOwnAccountsEnv()
    vi.stubEnv('SMTP_HOST', 'mail.example.com')
    mails.length = 0
    deliver.mockReset().mockImplementation(async (m: SendEmailArgs) => void mails.push(m))
  })
  afterEach(() => vi.unstubAllEnvs())
  afterAll(async () => {
    vi.unstubAllGlobals()
    if (!db) return
    if (orgIds.length) {
      await db.delete(schema.auditLog).where(inArray(schema.auditLog.organizationId, orgIds))
      await db.delete(schema.project).where(inArray(schema.project.organizationId, orgIds))
      await db.delete(schema.orgMember).where(inArray(schema.orgMember.organizationId, orgIds))
      await db.delete(schema.organization).where(inArray(schema.organization.id, orgIds))
    }
    if (userIds.length) await db.delete(schema.appUser).where(inArray(schema.appUser.id, userIds))
    await db.$client.end()
  })

  async function brand(organizationId: string, userId: string, email: string) {
    const [project] = await db
      .insert(schema.project)
      .values({ organizationId, name: 'Flagermus', slug: randomUUID(), createdBy: userId } as never)
      .returning()
    const projectId = project!.id
    await db
      .insert(schema.projectMember)
      .values({ projectId, userId, role: 'editor', memberEmail: email, memberName: 'Joan Jett' })
    return projectId
  }

  it.each([
    ['POST', 'update-user', { name: 'X' }],
    ['POST', 'change-password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }],
    ['POST', 'change-email', { newEmail: 'x@example.com' }],
    ['POST', 'delete-user', { password: PASSWORD }],
  ])('%s %s: nobody without a session, and never from another site', async (method, path, body) => {
    const p = await account()
    expect((await send(method, path, { body })).status).toBe(401)
    const headers = { origin: 'https://evil.example.net' }
    expect(await post(path, p.cookie, body, { headers })).toMatchObject({
      status: 403,
      code: 'cross_origin',
    })
    expect(await personExists(p.id)).toBe(true)
    expect((await signIn(p.email)).status).toBe(200)
  })

  describe('name', () => {
    it('is new everywhere: the session, the member lists and the next sign-in', async () => {
      const p = await account()
      const team = await org([p.id, 'owner'])
      const projectId = await brand(team, p.id, p.email)
      expect((await post('update-user', p.cookie, { name: '  Joan J. ' })).status).toBe(200)
      expect(await whoIs(p.cookie)).toMatchObject({ name: 'Joan J.', email: p.email })
      expect(await whoIs(await signedIn(p.email))).toMatchObject({ name: 'Joan J.' })
      const [member] = await db
        .select()
        .from(schema.projectMember)
        .where(eq(schema.projectMember.projectId, projectId))
      expect(member).toMatchObject({ memberName: 'Joan J.', memberEmail: p.email })
      expect((await post('update-user', p.cookie, { name: '   ' })).status).toBe(400)
    })

    it('ignores anything else in the request', async () => {
      const p = await account()
      await post('update-user', p.cookie, { name: 'Joan', email: 'x@example.com', id: 'other' })
      expect(await whoIs(p.cookie)).toMatchObject({ id: p.id, email: p.email })
    })
  })

  describe('password', () => {
    const change = (cookie: string, currentPassword: string, newPassword = NEW_PASSWORD) =>
      post('change-password', cookie, { currentPassword, newPassword })

    it('ends the other sessions and every link, and keeps this one', async () => {
      const p = await account()
      const team = await org([p.id, 'owner'])
      const phone = await signedIn(p.email)
      await post('sign-in/magic-link', undefined, { email: p.email })
      await vi.waitFor(() => expect(sentTo(p.email)).toHaveLength(1))
      expect((await change(p.cookie, PASSWORD)).status).toBe(200)
      expect(await whoIs(p.cookie)).toMatchObject({ id: p.id })
      expect(await whoIs(phone)).toBeUndefined()
      expect((await signIn(p.email)).status).toBe(401)
      expect((await signIn(p.email, NEW_PASSWORD)).status).toBe(200)
      expect(
        await db.select().from(schema.localLink).where(eq(schema.localLink.userId, p.id)),
      ).toEqual([])
      await vi.waitFor(() => expect(sentTo(p.email)).toHaveLength(2))
      const log = await logOf(team)
      expect(log).toMatchObject([{ action: 'account.password_changed', actorUserId: p.id }])
      expect(JSON.stringify(log)).not.toContain(NEW_PASSWORD)
    })

    it('a wrong current password, or a short new one, changes nothing', async () => {
      const p = await account()
      const phone = await signedIn(p.email)
      expect(await change(p.cookie, 'not-the-password')).toMatchObject({
        status: 403,
        code: 'wrong_password',
      })
      expect((await change(p.cookie, PASSWORD, 'short')).code).toBe('password_too_short')
      expect((await signIn(p.email)).status).toBe(200)
      expect(await whoIs(phone)).toMatchObject({ id: p.id })
    })

    it('ten wrong tries, then 429 for the right one too, also when deleting', async () => {
      const p = await account()
      for (let i = 0; i < 10; i++) expect((await change(p.cookie, 'wrong')).status).toBe(403)
      expect((await change(p.cookie, PASSWORD)).code).toBe('too_many_attempts')
      expect((await post('delete-user', p.cookie, { password: PASSWORD })).status).toBe(429)
    })
  })

  describe('e-mail address', () => {
    const newAddress = () => `new-${randomUUID().slice(0, 8)}@example.com`
    const ask = (cookie: string, newEmail: string) => post('change-email', cookie, { newEmail })
    const confirm = (token: string, cookie?: string) =>
      post('change-email/confirm', cookie, { token })
    const waiting = async (cookie: string) =>
      ((await call('GET', 'email-change', cookie)).body as { waiting: unknown }).waiting

    it('changes only when the old address and then the new one have confirmed', async () => {
      const p = await account()
      const team = await org([p.id, 'owner'])
      const next = newAddress()
      expect((await ask(p.cookie, next.toUpperCase())).status).toBe(200)
      expect(await waiting(p.cookie)).toEqual({ newEmail: next, waitingFor: 'current' })
      const first = await tokenFor(p.email)
      expect(sentTo(next)).toEqual([])

      expect((await confirm(first)).body).toEqual({ step: 'sent' })
      expect((await confirm(first)).code).toBe('link_invalid')
      expect(await waiting(p.cookie)).toEqual({ newEmail: next, waitingFor: 'new' })
      const second = await tokenFor(next)
      expect((await signIn(p.email)).status).toBe(200)
      expect((await signIn(next)).status).toBe(401)

      expect((await confirm(second)).body).toEqual({ step: 'changed' })
      await vi.waitFor(() => expect(sentTo(p.email)).toHaveLength(2))
      expect(sentTo(p.email)[1]!.text).not.toContain(next)
      expect(await waiting(p.cookie)).toBeNull()
      expect((await signIn(next)).status).toBe(200)
      expect((await signIn(p.email)).status).toBe(401)
      expect(await whoIs(p.cookie)).toMatchObject({ id: p.id, email: next })
      expect(await membersOf(team)).toMatchObject([{ userId: p.id, role: 'owner' }])
      const log = await logOf(team)
      expect(log).toMatchObject([{ action: 'account.email_changed' }])
      expect(JSON.stringify(log)).not.toContain(next)
    })

    it('🔴 a taken address: same answers, the owner gets a mail without a link, nothing changes', async () => {
      const p = await account()
      const other = await account('Nick Cave')
      const free = newAddress()
      const seen = []
      for (const to of [free, other.email]) {
        mails.length = 0
        const asked = await ask(p.cookie, to)
        const confirmed = await confirm(await tokenFor(p.email))
        await vi.waitFor(() => expect(sentTo(to)).toHaveLength(1))
        const { waitingFor } = (await waiting(p.cookie)) as { waitingFor: string }
        seen.push([asked.status, asked.body, confirmed.status, confirmed.body, waitingFor])
      }
      expect(seen[0]).toEqual(seen[1])
      expect(sentTo(other.email)[0]!.text).not.toMatch(/https?:/)
      expect(await whoIs(other.cookie)).toMatchObject({ id: other.id, email: other.email })
    })

    it('others asking for an address do not stop the person it belongs to', async () => {
      const [p, other] = [await account(), await account()]
      for (let i = 0; i < 5; i++) expect((await ask(other.cookie, p.email)).status).toBe(200)
      expect((await ask(p.cookie, newAddress())).status).toBe(200)
      expect((await ask(other.cookie, p.email)).code).toBe('too_many_attempts')
    })

    it('an address that was taken after the mail was sent stays with its owner', async () => {
      const p = await account()
      const next = newAddress()
      await ask(p.cookie, next)
      await confirm(await tokenFor(p.email))
      const token = await tokenFor(next)
      userIds.push(await insertOwnAccount(db, { email: next, password: NEW_PASSWORD }))
      expect((await confirm(token)).code).toBe('link_invalid')
      expect(await whoIs(p.cookie)).toMatchObject({ email: p.email })
    })

    it('cancelling, asking again and a new password each end the links sent before', async () => {
      const p = await account()
      const ends = [
        () => call('DELETE', 'email-change', p.cookie),
        () => ask(p.cookie, newAddress()),
        () =>
          post('change-password', p.cookie, { currentPassword: PASSWORD, newPassword: PASSWORD }),
      ]
      for (const end of ends) {
        mails.length = 0
        await ask(p.cookie, newAddress())
        const token = await tokenFor(p.email)
        expect((await end()).status).toBe(200)
        expect((await confirm(token)).code).toBe('link_invalid')
      }
      expect(await waiting(p.cookie)).toBeNull()
    })

    it('someone signed in as another person cannot confirm, and the link is kept', async () => {
      const p = await account()
      const other = await account()
      await ask(p.cookie, newAddress())
      const token = await tokenFor(p.email)
      expect((await confirm(token, other.cookie)).code).toBe('link_wrong_account')
      expect((await confirm(token)).status).toBe(200)
    })

    it('a link of another kind does not confirm a change, nor the other way round', async () => {
      const p = await account()
      await ask(p.cookie, newAddress())
      const token = await tokenFor(p.email)
      expect((await post('sign-in/link', undefined, { token })).code).toBe('link_invalid')
      expect(
        (await post('reset-password', undefined, { token, newPassword: NEW_PASSWORD })).code,
      ).toBe('link_invalid')
    })

    it('says so for the address the person has, and when there is no mail server', async () => {
      const p = await account()
      expect((await ask(p.cookie, p.email)).code).toBe('same_email')
      vi.stubEnv('SMTP_HOST', '')
      expect((await ask(p.cookie, newAddress())).code).toBe('mail_unavailable')
    })
  })

  describe('sessions', () => {
    it('lists the open ones with their browser, marks this one, and gives no key away', async () => {
      const p = await account()
      await signedIn(p.email, { 'user-agent': LAPTOP })
      const old = await signedIn(p.email)
      const rows = await listed(p.cookie)
      expect(rows).toHaveLength(3)
      expect(rows.filter((s) => s.current)).toHaveLength(1)
      expect(rows.map((s) => s.userAgent)).toContain(LAPTOP)
      expect(Object.keys(rows[0]!).sort()).toEqual([
        'createdAt',
        'current',
        'id',
        'lastSeenAt',
        'userAgent',
      ])
      // Too long without a request: over, though nobody has cleaned it up.
      const idle = (await listed(old)).find((s) => s.current)!
      await db
        .update(schema.appSession)
        .set({ lastSeenAt: new Date(Date.now() - 9 * 60 * 60 * 1000) })
        .where(eq(schema.appSession.id, idle.id))
      expect((await listed(p.cookie)).map((s) => s.id)).not.toContain(idle.id)
    })

    const end = (cookie: string | undefined, sessionId: string, headers = {}) =>
      call('DELETE', 'session', cookie, { params: { sessionId }, headers })

    it('ends one, which is out at its next request; someone else’s is not found', async () => {
      const p = await account()
      const other = await account('Nick Cave')
      const phone = await signedIn(p.email)
      const id = (await listed(phone)).find((s) => s.current)!.id
      expect((await end(other.cookie, id)).status).toBe(404)
      expect((await end(undefined, id)).status).toBe(401)
      expect((await end(p.cookie, id, { origin: 'https://evil.example.net' })).status).toBe(403)
      expect(await whoIs(phone)).toMatchObject({ id: p.id })
      expect((await end(p.cookie, id)).status).toBe(200)
      expect(await whoIs(phone)).toBeUndefined()
      expect((await end(p.cookie, id)).status).toBe(404)
      expect((await end(p.cookie, 'nonsense')).status).toBe(404)
      expect(await whoIs(p.cookie)).toMatchObject({ id: p.id })
    })

    it('signs out everywhere else, and touches nobody else', async () => {
      const p = await account()
      const other = await account()
      const phone = await signedIn(p.email)
      expect((await call('DELETE', 'sessions', p.cookie)).status).toBe(200)
      expect(await whoIs(phone)).toBeUndefined()
      expect(await whoIs(other.cookie)).toMatchObject({ id: other.id })
      expect(await listed(p.cookie)).toMatchObject([{ current: true }])
    })

    it('are not for keys', async () => {
      const { requireOwnSession } = await import('../own-session-request')
      const event = { context: { auth: { sub: 'machine:1' } } } as never
      expect(() => requireOwnSession(event)).toThrow(expect.objectContaining({ statusCode: 403 }))
    })
  })

  describe('download', () => {
    it('is complete: the person, teams with roles and sessions, and no secrets', async () => {
      const p = await account()
      const team = await org([p.id, 'owner'])
      const res = await call('GET', 'export', p.cookie)
      expect(res.body).toMatchObject({
        complete: true,
        identity: {
          user: { id: p.id, email: p.email, name: 'Joan Jett' },
          accounts: [{ type: 'password' }],
          organizations: [{ id: team, name: 'Sort Sol', role: 'owner' }],
          sessions: [{ userAgent: null }],
        },
      })
      const [hash] = await db
        .select({ password: schema.localAccount.password })
        .from(schema.localAccount)
        .where(eq(schema.localAccount.userId, p.id))
      const text = JSON.stringify(res.body)
      expect(text).not.toContain(hash!.password)
      expect(text).not.toMatch(/tokenHash|token_hash/)
      expect(await call('GET', 'export', p.cookie)).toMatchObject({
        status: 429,
        code: 'export_too_soon',
      })
    })
  })

  describe('deletion', () => {
    const remove = (cookie: string, password = PASSWORD) =>
      post('delete-user', cookie, { password })

    it('removes the person and their access, and leaves the brand and its versions', async () => {
      const p = await account()
      const owner = await account('Nick Cave')
      const team = await org([owner.id, 'owner'], [p.id, 'editor'])
      const projectId = await brand(team, p.id, p.email)
      await db.insert(schema.configVersion).values({
        projectId,
        version: 1,
        tokensJson: {},
        status: 'published',
        publishedBy: p.id,
        publishedByEmail: p.email,
      })
      const phone = await signedIn(p.email)

      expect((await remove(p.cookie, 'wrong')).code).toBe('wrong_password')
      expect(await personExists(p.id)).toBe(true)
      const gone = await remove(p.cookie)
      expect(gone.status).toBe(200)
      expect(gone.setCookie.join()).toContain('Max-Age=0')

      expect(await personExists(p.id)).toBe(false)
      for (const cookie of [p.cookie, phone]) expect(await whoIs(cookie)).toBeUndefined()
      expect((await signIn(p.email)).status).toBe(401)
      expect(await membersOf(team)).toMatchObject([{ userId: owner.id }])
      expect(
        await db.select().from(schema.projectMember).where(eq(schema.projectMember.userId, p.id)),
      ).toEqual([])
      const versions = await db
        .select()
        .from(schema.configVersion)
        .where(eq(schema.configVersion.projectId, projectId))
      expect(versions).toMatchObject([
        { version: 1, status: 'published', publishedByEmail: 'deleted@redacted' },
      ])
      const log = await logOf(team)
      expect(log).toMatchObject([
        { action: 'account.deleted', actorUserId: p.id, targetLabel: null },
      ])
      expect(JSON.stringify(log)).not.toContain(p.email)
    })

    it('stops the only owner, and a disabled co-owner does not count', async () => {
      const p = await account()
      const other = await account()
      const team = await org([p.id, 'owner'], [other.id, 'owner'])
      await sessions.disableUser(db, other.id)
      expect(await remove(p.cookie)).toMatchObject({ status: 409, code: 'last_owner' })
      expect(await whoIs(p.cookie)).toMatchObject({ id: p.id })
      expect(await membersOf(team)).toHaveLength(2)
      await sessions.enableUser(db, other.id)
      expect((await remove(p.cookie)).status).toBe(200)
    })

    /** Runs `during` while the person is held, and `meanwhile` is waiting for them. */
    async function whileHeld<T>(id: string, meanwhile: () => Promise<T>, during: SQL) {
      let waiting: Promise<T>
      await db.transaction(async (tx) => {
        const [me] = await tx.execute(sql`select pg_backend_pid() pid`)
        await tx.execute(sql`select 1 from app_user where id = ${id} for update`)
        waiting = meanwhile()
        await vi.waitFor(async () => {
          const blocked = await db.execute(
            sql`select 1 from pg_stat_activity a where ${me!.pid}::int = any(pg_blocking_pids(a.pid))`,
          )
          expect(blocked).not.toHaveLength(0)
        }, 5000)
        await tx.execute(during)
      })
      return waiting!
    }
    const deletionOf = (id: string) => sql`delete from app_user where id = ${id}`

    it('🔴 nobody becomes owner of anything while they are being deleted', async () => {
      const orgs = await import('../local-orgs')
      const [owner, p] = [await account(), await account()]
      const team = await org([owner.id, 'owner'])
      const { token } = await orgs.createInvitation(db, owner, team, {
        email: p.email,
        role: 'owner',
      })
      const accept = () =>
        orgs
          .acceptInvitation(db, { ...p, emailVerified: true }, token, {
            requireEmailVerified: true,
          })
          .catch((err: { code: string }) => err.code)
      expect(await whileHeld(p.id, accept, deletionOf(p.id))).toBe('invitation_invalid')
      expect(await membersOf(team)).toMatchObject([{ userId: owner.id }])

      const q = await account()
      const slug = randomUUID()
      const create = () =>
        orgs
          .createOrganization(db, q, { name: 'Nobody', slug })
          .catch((err: { code: string }) => err.code)
      expect(await whileHeld(q.id, create, deletionOf(q.id))).toBe('forbidden')
      expect(
        await db.select().from(schema.organization).where(eq(schema.organization.slug, slug)),
      ).toEqual([])
    })

    it('🔴 a sign-in that was under way does not bring the old address back', async () => {
      const p = await account()
      const change = sql`with a as (
          update app_user set email = id || '@new.example' where id = ${p.id}
        ) update local_user set email = id || '@new.example' where id = ${p.id}`
      expect((await whileHeld(p.id, () => signIn(p.email), change)).status).toBe(401)
      expect(await whoIs(p.cookie)).toMatchObject({ email: `${p.id}@new.example` })
    })

    it('takes the invitations sent to the address along, and nobody else’s', async () => {
      const [owner, p] = [await account(), await account()]
      const team = await org([owner.id, 'owner'])
      const { createInvitation } = await import('../local-orgs')
      for (const email of [p.email, 'nick@example.com'])
        await createInvitation(db, owner, team, { email, role: 'viewer' })
      expect((await remove(p.cookie)).status).toBe(200)
      const left = await db
        .select({ email: schema.orgInvitation.email })
        .from(schema.orgInvitation)
        .where(eq(schema.orgInvitation.organizationId, team))
      expect(left).toEqual([{ email: 'nick@example.com' }])
    })

    it('an address left earlier is not kept in invitations that are over', async () => {
      const [owner, p] = [await account(), await account()]
      const team = await org([owner.id, 'owner'])
      const { createInvitation } = await import('../local-orgs')
      const { forgetAddress } = await import('../forget-person')
      await createInvitation(db, owner, team, { email: p.email, role: 'viewer' })
      const left = () =>
        db.select().from(schema.orgInvitation).where(eq(schema.orgInvitation.organizationId, team))
      await forgetAddress(db, p.id, p.email, { onlyOver: true })
      expect(await left()).toHaveLength(1)
      await db
        .update(schema.orgInvitation)
        .set({ acceptedAt: new Date() })
        .where(eq(schema.orgInvitation.organizationId, team))
      await post('change-email', p.cookie, { newEmail: `new-${p.email}` })
      await post('change-email/confirm', p.cookie, { token: await tokenFor(p.email) })
      const token = await tokenFor(`new-${p.email}`)
      expect((await post('change-email/confirm', p.cookie, { token })).status).toBe(200)
      expect(await left()).toEqual([])
    })

    it('🔴 two owners who delete at the same time leave one of them', async () => {
      const [a, b] = [await account(), await account()]
      const team = await org([a.id, 'owner'], [b.id, 'owner'])
      const answers = await Promise.all([remove(a.cookie), remove(b.cookie)])
      expect(answers.map((r) => r.status).sort()).toEqual([200, 409])
      expect(await membersOf(team)).toHaveLength(1)
    })
  })

  describe('company sign-in (AUTH_MODE=oidc)', () => {
    async function companyPerson() {
      vi.stubEnv('AUTH_MODE', 'oidc')
      vi.stubEnv('OIDC_ISSUER', 'https://idp.example.com')
      vi.stubEnv('OIDC_CLIENT_ID', 'studio')
      const { readSessionConfig } = await import('../session-config')
      const cfg = readSessionConfig()
      const id = randomUUID()
      userIds.push(id)
      await db.insert(schema.appUser).values({ id, email: `${id}@example.com`, name: 'Kim' })
      await db
        .insert(schema.userIdentity)
        .values({ issuer: 'https://idp.example.com', subject: id, userId: id })
      const open = async () => {
        const s = await sessions.createSession(db, cfg, { userId: id, idToken: 'id-token-text' })
        return { headers: { cookie: `${cfg.cookie.name}=${s.token}` } }
      }
      return { id, open }
    }

    it('lists and ends sessions, and downloads the whole export', async () => {
      const p = await companyPerson()
      const [here] = [await p.open(), await p.open()]
      const list = await call('GET', 'sessions', undefined, here)
      expect((list.body as { sessions: unknown[] }).sessions).toHaveLength(2)
      expect((await call('DELETE', 'sessions', undefined, here)).status).toBe(200)
      const file = await call('GET', 'export', undefined, here)
      expect(file.body).toMatchObject({
        complete: true,
        identity: { accounts: [{ type: 'oidc', subject: p.id }], sessions: [{}] },
      })
      expect(JSON.stringify(file.body)).not.toContain('id-token-text')
    })

    it('has no name, password or address to change here', async () => {
      const p = await companyPerson()
      const here = await p.open()
      for (const path of ['update-user', 'change-password', 'change-email'])
        expect((await send('POST', path, { body: {}, ...here })).status).toBe(501)
      expect((await call('GET', 'email-change', undefined, here)).status).toBe(404)
    })

    it('deletes what Studio has without a password, but never the only owner', async () => {
      const p = await companyPerson()
      const here = await p.open()
      const team = await org([p.id, 'owner'])
      expect((await send('POST', 'delete-user', { body: {}, ...here })).code).toBe('last_owner')
      const other = await companyPerson()
      await db
        .insert(schema.orgMember)
        .values({ organizationId: team, userId: other.id, role: 'owner' })
      expect((await send('POST', 'delete-user', { body: {}, ...here })).status).toBe(200)
      expect(await personExists(p.id)).toBe(false)
      expect(await membersOf(team)).toMatchObject([{ userId: other.id }])
    })
  })
})
