import { randomUUID } from 'node:crypto'
import { eq, inArray, sql } from 'drizzle-orm'
import { createError, getRequestHeader, getRequestIP } from 'h3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { insertOwnAccount } from '~~/tests/helpers/own-account'
import {
  ORIGIN,
  randomAddress,
  send,
  stubOwnAccountsEnv,
  type Sent,
} from '~~/tests/helpers/own-accounts-route'
import type { SendEmailArgs } from '../email'
import type { lockPerson as LockPerson } from './session'

// One-time links in AUTH_MODE=local, against a REAL Postgres and the real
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

let db: typeof import('~~/server/db').db
let schema: typeof import('~~/server/db/schema')
let sessions: typeof import('../oidc/sessions')
let operator: typeof import('./operator-link')
let lockPerson: typeof LockPerson
const userIds: string[] = []
const orgIds: string[] = []

async function account(over: { emailVerified?: boolean } = {}) {
  const email = `joan-${randomUUID().slice(0, 8)}@example.com`
  const id = await insertOwnAccount(db, { email, password: PASSWORD, ...over })
  userIds.push(id)
  return { id, email }
}
const ask = (path: string, email: string, extra: object = {}, sent: Sent = {}) =>
  send('POST', path, { body: { email, ...extra }, ...sent })
const signIn = (email: string, password: string) =>
  send('POST', 'sign-in/email', { body: { email, password } })
const sentTo = (email: string) => mails.filter((m) => m.to === email)
const sessionsOf = (id: string) =>
  db.select().from(schema.appSession).where(eq(schema.appSession.userId, id))

/** The link in the newest e-mail to an address, taken apart. */
async function linkFor(email: string) {
  await vi.waitFor(() => expect(sentTo(email)).not.toHaveLength(0))
  const url = new URL(/https?:\S+/.exec(sentTo(email).at(-1)!.text)![0])
  const params = new URLSearchParams(url.hash.slice(1))
  return { url, params, token: params.get('token')! }
}
/** Waits for work done after the answer, by sending a mail that is known to come. */
async function settled() {
  const control = await account()
  await ask('request-password-reset', control.email)
  await linkFor(control.email)
}
async function expire(userId: string) {
  await db
    .update(schema.localLink)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(schema.localLink.userId, userId))
}

const SLOW = { timeout: 60_000 }

describe.skipIf(!DATABASE_URL)('own accounts: links by e-mail (real Postgres)', SLOW, () => {
  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('createError', createError)
    vi.stubGlobal('getRequestIP', getRequestIP)
    vi.stubGlobal('getRequestHeader', getRequestHeader)
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    sessions = await import('../oidc/sessions')
    operator = await import('./operator-link')
    ;({ lockPerson } = await import('./session'))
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
      await db.delete(schema.orgMember).where(inArray(schema.orgMember.organizationId, orgIds))
    }
    if (userIds.length) await db.delete(schema.appUser).where(inArray(schema.appUser.id, userIds))
    await db.$client.end()
  })

  it('confirms an address once, and only then can the person sign in', async () => {
    const p = await account({ emailVerified: false })
    expect((await signIn(p.email, PASSWORD)).code).toBe('email_unverified')
    await ask('send-verification-email', p.email, { callbackURL: '/invitations/7' })
    const { url, params, token } = await linkFor(p.email)
    expect(url.origin + url.pathname).toBe(`${ORIGIN}/verify`)
    expect(params.get('next')).toBe('/invitations/7')

    const first = await send('POST', 'verify-email', { body: { token } })
    expect(first).toMatchObject({ status: 200, token: undefined })
    expect(await send('POST', 'verify-email', { body: { token } })).toMatchObject({
      status: 400,
      code: 'link_invalid',
    })
    expect((await signIn(p.email, PASSWORD)).status).toBe(200)
  })

  it('signs in once with a link', async () => {
    const p = await account()
    await ask('sign-in/magic-link', p.email.toUpperCase())
    const { url, token } = await linkFor(p.email)
    expect(url.pathname).toBe('/sign-in-link')
    const res = await send('POST', 'sign-in/link', { body: { token } })
    expect(res.body).toMatchObject({ user: { id: p.id } })
    const next = await send('GET', 'get-session', { cookie: res.token! })
    expect(next.body).toMatchObject({ user: { id: p.id } })
    expect(await send('POST', 'sign-in/link', { body: { token } })).toMatchObject({
      status: 400,
      code: 'link_invalid',
      token: undefined,
    })
  })

  it('a new password ends the old one, every session and every other link', async () => {
    const p = await account()
    const org = randomUUID()
    orgIds.push(org)
    await db.insert(schema.orgMember).values({ organizationId: org, userId: p.id, role: 'viewer' })
    const open = await signIn(p.email, PASSWORD)
    await ask('sign-in/magic-link', p.email)
    const other = await linkFor(p.email)
    mails.length = 0
    await ask('request-password-reset', p.email)
    const { url, token } = await linkFor(p.email)
    expect(url.pathname).toBe('/reset-password')

    const body = { token, newPassword: NEW_PASSWORD }
    expect((await send('POST', 'reset-password', { body })).status).toBe(200)
    expect(await sessionsOf(p.id)).toEqual([])
    expect((await send('GET', 'get-session', { cookie: open.token! })).body).toBeNull()
    expect((await signIn(p.email, PASSWORD)).status).toBe(401)
    expect((await signIn(p.email, NEW_PASSWORD)).status).toBe(200)
    expect((await send('POST', 'reset-password', { body })).code).toBe('link_invalid')
    expect((await send('POST', 'sign-in/link', { body: { token: other.token } })).code).toBe(
      'link_invalid',
    )

    await vi.waitFor(() => expect(sentTo(p.email)).toHaveLength(2))
    expect(sentTo(p.email)[1]!.subject).toContain('ændret')
    const log = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.organizationId, org))
    expect(log).toMatchObject([{ action: 'account.password_changed', actorUserId: p.id }])
    expect(JSON.stringify(log)).not.toContain(NEW_PASSWORD)
    expect(JSON.stringify(log)).not.toContain(token)
  })

  it('a short password is refused, and the link still works', async () => {
    const p = await account()
    await ask('request-password-reset', p.email)
    const { token } = await linkFor(p.email)
    const short = { token, newPassword: 'x'.repeat(11) }
    expect((await send('POST', 'reset-password', { body: short })).code).toBe('password_too_short')
    const good = { token, newPassword: 'x'.repeat(12) }
    expect((await send('POST', 'reset-password', { body: good })).status).toBe(200)
  })

  it('two requests with the same link at once: one wins', async () => {
    const p = await account()
    await ask('request-password-reset', p.email)
    const { token } = await linkFor(p.email)
    const tries = await Promise.all(
      ['first-password-1', 'second-password-2'].map((newPassword) =>
        send('POST', 'reset-password', { body: { token, newPassword } }),
      ),
    )
    expect(tries.map((r) => r.status).sort()).toEqual([200, 400])
  })

  it.each([
    ['send-verification-email', 'verify-email', false, 24 * 60],
    ['sign-in/magic-link', 'sign-in/link', true, 10],
    ['request-password-reset', 'reset-password', true, 60],
  ])('%s: the link has its own life, says when it expired, and fits no other use', async (...c) => {
    const [askPath, usePath, emailVerified, minutes] = c
    const p = await account({ emailVerified })
    await ask(askPath, p.email)
    const { token } = await linkFor(p.email)
    const [row] = await db.select().from(schema.localLink).where(eq(schema.localLink.userId, p.id))
    expect(row!.expiresAt.getTime() - row!.createdAt.getTime()).toBe(minutes * 60_000)
    expect(JSON.stringify(row)).not.toContain(token)

    const body = { token, newPassword: NEW_PASSWORD }
    for (const path of ['verify-email', 'sign-in/link', 'reset-password'])
      if (path !== usePath) expect((await send('POST', path, { body })).code).toBe('link_invalid')
    await expire(p.id)
    expect(await send('POST', usePath, { body })).toMatchObject({
      status: 400,
      code: 'link_expired',
    })
  })

  it('answers the same for an address without an account, and sends nothing', async () => {
    const p = await account()
    const nobody = `nobody-${randomUUID()}@example.com`
    for (const path of [
      'sign-in/magic-link',
      'request-password-reset',
      'send-verification-email',
    ]) {
      const known = await ask(path, p.email)
      const unknown = await ask(path, nobody)
      expect({ status: unknown.status, body: unknown.body }).toEqual({
        status: known.status,
        body: known.body,
      })
      expect(known).toMatchObject({ status: 200, body: { status: true } })
    }
    await settled()
    expect(sentTo(nobody)).toEqual([])
    // The address was confirmed already, so only two of the three were sent.
    expect(sentTo(p.email)).toHaveLength(2)
  })

  it('🔴 a sign-in link never confirms an address by the way', async () => {
    // Someone else may have made the account and know its password.
    const p = await account({ emailVerified: false })
    await ask('sign-in/magic-link', p.email)
    const { url } = await linkFor(p.email)
    expect(url.pathname).toBe('/verify')
    expect((await signIn(p.email, PASSWORD)).code).toBe('email_unverified')
  })

  it('a disabled person gets no e-mail, and an earlier link opens nothing', async () => {
    const p = await account()
    await ask('sign-in/magic-link', p.email)
    const { token } = await linkFor(p.email)
    await sessions.disableUser(db, p.id)
    expect((await send('POST', 'sign-in/link', { body: { token } })).code).toBe('link_invalid')
    mails.length = 0
    await ask('sign-in/magic-link', p.email)
    await settled()
    expect(sentTo(p.email)).toEqual([])
    expect(await sessionsOf(p.id)).toEqual([])
  })

  it('a link made for an earlier address is dead', async () => {
    const p = await account()
    await ask('request-password-reset', p.email)
    const { token } = await linkFor(p.email)
    await db
      .update(schema.localUser)
      .set({ email: `new-${p.email}` })
      .where(eq(schema.localUser.id, p.id))
    const body = { token, newPassword: NEW_PASSWORD }
    expect((await send('POST', 'reset-password', { body })).code).toBe('link_invalid')
  })

  it('someone signed in as another person is told, and the link is kept', async () => {
    const p = await account({ emailVerified: false })
    const other = await account()
    const { token: cookie } = await signIn(other.email, PASSWORD)
    await ask('send-verification-email', p.email)
    const { token } = await linkFor(p.email)
    expect(await send('POST', 'verify-email', { body: { token }, cookie: cookie! })).toMatchObject({
      status: 409,
      code: 'link_wrong_account',
    })
    expect((await send('POST', 'verify-email', { body: { token } })).status).toBe(200)
  })

  it('the link points at the configured address, never at what the request says', async () => {
    const p = await account()
    const headers = { host: 'evil.example.net', 'x-forwarded-host': 'evil.example.net' }
    await ask(
      'sign-in/magic-link',
      p.email,
      { callbackURL: 'https://evil.example.net/' },
      { headers },
    )
    const { url, params } = await linkFor(p.email)
    expect(url.origin).toBe(ORIGIN)
    expect(params.has('next')).toBe(false)
  })

  it('a sign-in link does not move someone from their own account to another', async () => {
    const p = await account()
    const other = await account()
    const { token: cookie } = await signIn(other.email, PASSWORD)
    await ask('sign-in/magic-link', p.email)
    const { token } = await linkFor(p.email)
    expect(await send('POST', 'sign-in/link', { body: { token }, cookie: cookie! })).toMatchObject({
      status: 409,
      code: 'link_wrong_account',
      token: undefined,
    })
    expect((await send('POST', 'sign-in/link', { body: { token } })).status).toBe(200)
  })

  it('🔴 a sign-in under way when the password changes leaves no session', async () => {
    const p = await account()
    await ask('sign-in/magic-link', p.email)
    const { token } = await linkFor(p.email)
    let waiting: ReturnType<typeof send>[] = []
    // Holds the person as a new password does, until both sign-ins wait for it.
    await db.transaction(async (tx) => {
      await lockPerson(tx, p.id)
      const [me] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`)
      waiting = [signIn(p.email, PASSWORD), send('POST', 'sign-in/link', { body: { token } })]
      await vi.waitFor(
        async () => {
          const [row] = await db.execute<{ n: number }>(
            // The first waits for this transaction, the second for the first.
            sql`with first as (
                  select pid from pg_stat_activity where ${me!.pid} = any(pg_blocking_pids(pid))
                )
                select count(*)::int as n from pg_stat_activity
                where pid in (select pid from first)
                   or pg_blocking_pids(pid) && array(select pid from first)`,
          )
          expect(row!.n).toBe(2)
        },
        { timeout: 10_000 },
      )
      await tx
        .update(schema.localAccount)
        .set({ password: 'another-hash' })
        .where(eq(schema.localAccount.userId, p.id))
      await tx.delete(schema.localLink).where(eq(schema.localLink.userId, p.id))
      await tx.delete(schema.appSession).where(eq(schema.appSession.userId, p.id))
    })
    expect((await Promise.all(waiting)).map((r) => r.code)).toEqual([
      'invalid_credentials',
      'link_invalid',
    ])
    expect(await sessionsOf(p.id)).toEqual([])
  })

  it('a link from before a person was disabled stays dead when they are enabled', async () => {
    const p = await account()
    await ask('request-password-reset', p.email)
    const { token } = await linkFor(p.email)
    await sessions.disableUser(db, p.id)
    await sessions.enableUser(db, p.id)
    const body = { token, newPassword: NEW_PASSWORD }
    expect((await send('POST', 'reset-password', { body })).code).toBe('link_invalid')
  })

  it('another site can neither ask for a link nor use one', async () => {
    const p = await account()
    await ask('sign-in/magic-link', p.email)
    const { token } = await linkFor(p.email)
    const headers = { origin: 'https://evil.example.net' }
    expect((await ask('sign-in/magic-link', p.email, {}, { headers })).status).toBe(403)
    expect((await send('POST', 'sign-in/link', { body: { token }, headers })).status).toBe(403)
    expect(await sessionsOf(p.id)).toEqual([])
  })

  it('five e-mails of a kind to one address, known or not, then 429', async () => {
    const p = await account()
    for (const email of [p.email, `nobody-${randomUUID()}@example.com`]) {
      for (let i = 0; i < 5; i++)
        expect((await ask('request-password-reset', email)).status).toBe(200)
      // Asking for one kind of link does not use up another.
      expect((await ask('sign-in/magic-link', email)).status).toBe(200)
      const blocked = await ask('request-password-reset', email)
      expect(blocked).toMatchObject({ status: 429, code: 'too_many_attempts' })
      expect(Number(blocked.retryAfter)).toBeGreaterThan(0)
    }
  })

  it('one network address is limited, both in asking and in guessing', async () => {
    const address = randomAddress()
    const asked = await Promise.all(
      Array.from({ length: 31 }, () =>
        ask('sign-in/magic-link', `nobody-${randomUUID()}@example.com`, {}, { address }),
      ),
    )
    expect(asked.filter((r) => r.status === 429)).toHaveLength(1)
    const guessed = await Promise.all(
      Array.from({ length: 61 }, () =>
        send('POST', 'sign-in/link', { body: { token: randomUUID() }, address }),
      ),
    )
    expect(guessed.filter((r) => r.status === 429)).toHaveLength(1)
  })

  it('a new password clears the count of failed sign-ins', async () => {
    const p = await account()
    for (let i = 0; i < 10; i++) await signIn(p.email, 'wrong-password')
    expect((await signIn(p.email, PASSWORD)).status).toBe(429)
    await ask('request-password-reset', p.email)
    const { token } = await linkFor(p.email)
    await send('POST', 'reset-password', { body: { token, newPassword: NEW_PASSWORD } })
    expect((await signIn(p.email, NEW_PASSWORD)).status).toBe(200)
  })

  it('a mail server that is down changes no answer, and the address stays out of the log', async () => {
    const p = await account()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    deliver.mockRejectedValue(
      Object.assign(new Error(`550 no mailbox <${p.email}>`), { code: 'EENVELOPE' }),
    )
    expect((await ask('sign-in/magic-link', p.email)).status).toBe(200)
    await vi.waitFor(() => expect(log).toHaveBeenCalled())
    const logged = JSON.stringify(log.mock.calls)
    log.mockRestore()
    expect(logged).toContain('EENVELOPE')
    expect(logged).not.toContain(p.email)
  })

  it('without a mail server nothing is sent or logged, and the operator can make a link', async () => {
    vi.stubEnv('SMTP_HOST', '')
    const p = await account()
    expect(await ask('request-password-reset', p.email)).toMatchObject({
      status: 501,
      code: 'mail_unavailable',
    })
    expect(deliver).not.toHaveBeenCalled()

    const url = new URL(
      await operator.makeOperatorLink(db, ORIGIN, { email: p.email, purpose: 'password' }),
    )
    const token = new URLSearchParams(url.hash.slice(1)).get('token')
    const body = { token, newPassword: NEW_PASSWORD }
    expect((await send('POST', 'reset-password', { body })).status).toBe(200)
    expect((await signIn(p.email, NEW_PASSWORD)).status).toBe(200)
    expect(deliver).not.toHaveBeenCalled()
  })

  it('the operator command refuses what would not work', async () => {
    const make = (email: string, purpose: 'password' | 'confirm' | 'sign-in') =>
      operator.makeOperatorLink(db, ORIGIN, { email, purpose })
    const confirmed = await account()
    const waiting = await account({ emailVerified: false })
    await expect(make('nobody@example.com', 'password')).rejects.toThrow('no enabled person')
    await expect(make(confirmed.email, 'confirm')).rejects.toThrow('already confirmed')
    await expect(make(waiting.email, 'sign-in')).rejects.toThrow('not confirmed')
  })

  it('a body that is not what the route takes is a 400', async () => {
    for (const path of ['sign-in/magic-link', 'sign-in/link', 'verify-email', 'reset-password'])
      for (const body of [null, {}, { email: 'x', token: '' }])
        expect((await send('POST', path, { body })).status).toBe(400)
  })
})
