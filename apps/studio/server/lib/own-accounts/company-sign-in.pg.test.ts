import { randomUUID } from 'node:crypto'
import { eq, inArray } from 'drizzle-orm'
import { createError, getRequestHeader, getRequestIP } from 'h3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { insertOwnAccount } from '~~/tests/helpers/own-account'
import { COOKIE, ORIGIN, send, stubOwnAccountsEnv } from '~~/tests/helpers/own-accounts-route'
import { startFakeIdp, type FakeIdp } from '../oidc/fake-idp'

// Company sign-in next to own accounts (AUTH_MODE=local with OIDC_* set),
// against a REAL Postgres, the real routes and a small identity provider.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}

const PASSWORD = 'i-love-rock-n-roll'
const STATE_COOKIE = '__Host-studio_oidc'

let db: typeof import('~~/server/db').db
let schema: typeof import('~~/server/db/schema')
let idp: FakeIdp
const routes: Record<string, unknown> = {}
const emails: string[] = []
const orgIds: string[] = []

const newEmail = () => {
  const email = `kim-${randomUUID().slice(0, 8)}@example.com`
  emails.push(email)
  return email
}

async function begin(next = '/orgs/sonic', cookie?: string) {
  const path = `/api/oidc/login?next=${encodeURIComponent(next)}`
  const r = await send('GET', path, { route: routes.login, cookie })
  const to = String(r.event.node.res.getHeader('location'))
  const state = r.setCookie.map((c) => new RegExp(`^${STATE_COOKIE}=([^;]+)`).exec(c)?.[1])[0]
  return { ...r, to, state }
}

/** The whole way: to the company and back. */
async function company(
  claims: Record<string, unknown>,
  { sub = randomUUID() as string, cookie }: { sub?: string; cookie?: string } = {},
) {
  const { to, state } = await begin()
  idp.next = { sub, nonce: new URL(to).searchParams.get('nonce')!, claims }
  const r = await send('GET', `/api/oidc/callback?code=abc&state=${state}`, {
    route: routes.callback,
    headers: { cookie: `${STATE_COOKIE}=${state}${cookie ? `; ${COOKIE}=${cookie}` : ''}` },
  })
  return { ...r, sub, to: String(r.event.node.res.getHeader('location')) }
}
const kimAt = (email: string, more = {}) => ({ email, email_verified: true, name: 'Kim', ...more })

const signIn = (email: string) =>
  send('POST', 'sign-in/email', { body: { email, password: PASSWORD } })
const post = (path: string, cookie: string | undefined, body: object = {}) =>
  send('POST', path, { cookie, body })
const whoIs = async (cookie?: string) =>
  ((await send('GET', 'get-session', { cookie })).body as { user: Record<string, unknown> } | null)
    ?.user
const peopleAt = (email: string) =>
  db.select().from(schema.appUser).where(eq(schema.appUser.email, email))

async function invitation(email: string) {
  const { createInvitation } = await import('../local-orgs')
  const [owner, team] = [newEmail(), randomUUID()]
  const id = await insertOwnAccount(db, { email: owner, password: PASSWORD })
  orgIds.push(team)
  await db.insert(schema.organization).values({ id: team, name: 'Sonic Youth', slug: team })
  await db.insert(schema.orgMember).values({ organizationId: team, userId: id, role: 'owner' })
  const made = await createInvitation(db, { id, email: owner }, team, { email, role: 'viewer' })
  return { team, token: made.token }
}
const waiting = (team: string) =>
  db.select().from(schema.orgInvitation).where(eq(schema.orgInvitation.organizationId, team))

const SLOW = { timeout: 60_000 }

describe.skipIf(!DATABASE_URL)('company sign-in next to own accounts', SLOW, () => {
  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('defineRouteMeta', () => {})
    vi.stubGlobal('createError', createError)
    vi.stubGlobal('getRequestIP', getRequestIP)
    vi.stubGlobal('getRequestHeader', getRequestHeader)
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    routes.login = (await import('~~/server/api/oidc/login.get')).default
    routes.callback = (await import('~~/server/api/oidc/callback.get')).default
    routes.session = (await import('~~/server/api/oidc/session.get')).default
    idp = await startFakeIdp()
  })
  beforeEach(() => {
    stubOwnAccountsEnv()
    vi.stubEnv('OIDC_ISSUER', idp.issuer)
    vi.stubEnv('OIDC_CLIENT_ID', idp.clientId)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })
  afterAll(async () => {
    vi.unstubAllGlobals()
    await idp?.close()
    if (!db) return
    if (orgIds.length) {
      await db.delete(schema.auditLog).where(inArray(schema.auditLog.organizationId, orgIds))
      await db.delete(schema.orgMember).where(inArray(schema.orgMember.organizationId, orgIds))
      await db.delete(schema.organization).where(inArray(schema.organization.id, orgIds))
    }
    if (emails.length) await db.delete(schema.appUser).where(inArray(schema.appUser.email, emails))
    await db.$client.end()
  })

  it('🔴 the same address in both ways is two people, whoever comes first', async () => {
    const [ownFirst, companyFirst] = [newEmail(), newEmail()]
    const own = await insertOwnAccount(db, { email: ownFirst, password: PASSWORD })
    const c = await company(kimAt(ownFirst))
    expect(c.to).toBe('/orgs/sonic')
    expect(await whoIs(c.token)).toMatchObject({ email: ownFirst, companyAccount: true })
    expect((await whoIs(c.token))!.id).not.toBe(own)
    expect(await whoIs((await signIn(ownFirst)).token)).toMatchObject({
      id: own,
      companyAccount: false,
    })
    expect(await peopleAt(ownFirst)).toHaveLength(2)

    const first = await company(kimAt(companyFirst))
    await insertOwnAccount(db, { email: companyFirst, password: PASSWORD })
    const id = (await whoIs(first.token))!.id
    const again = await company(kimAt(companyFirst), { sub: first.sub })
    expect((await whoIs(again.token))!.id).toBe(id)
    expect((await whoIs((await signIn(companyFirst)).token))!.id).not.toBe(id)
  })

  it('a company account has no password here, and a password never opens it', async () => {
    const email = newEmail()
    await company(kimAt(email))
    expect((await signIn(email)).code).toBe('invalid_credentials')
    expect((await post('request-password-reset', undefined, { email })).status).not.toBe(500)
    expect(
      await db.select().from(schema.localLink).where(eq(schema.localLink.email, email)),
    ).toEqual([])
  })

  it('a company account changes no name, password or address in Studio', async () => {
    const { token } = await company(kimAt(newEmail()))
    vi.stubEnv('SMTP_HOST', 'mail.example.com')
    const tries: [string, object][] = [
      ['update-user', { name: 'Someone Else' }],
      ['change-password', { currentPassword: 'x', newPassword: 'bad-reputation-again' }],
      ['change-email', { newEmail: newEmail() }],
    ]
    for (const [path, body] of tries)
      expect(await post(path, token, body)).toMatchObject({ status: 403, code: 'company_account' })
    expect(await whoIs(token)).toMatchObject({ name: 'Kim' })
  })

  it('🔴 deleting: no password for a company account, but still one for an own account', async () => {
    const email = newEmail()
    await insertOwnAccount(db, { email, password: PASSWORD })
    const own = (await signIn(email)).token
    const { token } = await company(kimAt(email))
    expect((await post('delete-user', own)).status).toBe(400)
    expect((await post('delete-user', token)).status).toBe(200)
    expect(await whoIs(token)).toBeUndefined()
    expect(await whoIs(own)).toMatchObject({ email })
  })

  it('an invitation stays for the other person at the address when one of them leaves', async () => {
    const email = newEmail()
    await insertOwnAccount(db, { email, password: PASSWORD })
    const own = (await signIn(email)).token
    const c = await company(kimAt(email))
    const { team } = await invitation(email)
    expect((await post('delete-user', c.token)).status).toBe(200)
    expect(await waiting(team)).toHaveLength(1)
    expect((await post('delete-user', own, { password: PASSWORD })).status).toBe(200)
    expect(await waiting(team)).toEqual([])
  })

  it('🔴 an address the company has not confirmed opens no invitation', async () => {
    const email = newEmail()
    const { team, token } = await invitation(email)
    const { acceptInvitationLocal } = await import('../org-membership-local')
    const accept = async (cookie?: string) =>
      acceptInvitationLocal(db, (await send('GET', 'get-session', { cookie })).event, token)
    const unsure = await company(kimAt(email, { email_verified: false }))
    await expect(accept(unsure.token)).rejects.toMatchObject({ statusCode: 403 })
    const sure = await company(kimAt(email))
    await accept(sure.token)
    expect(
      await db.select().from(schema.orgMember).where(eq(schema.orgMember.organizationId, team)),
    ).toHaveLength(2)
  })

  it('signing in ends the session this browser had, as someone else', async () => {
    const email = newEmail()
    await insertOwnAccount(db, { email, password: PASSWORD })
    const before = (await signIn(email)).token!
    const { token } = await company(kimAt(newEmail()), { cookie: before })
    expect(await whoIs(token)).toMatchObject({ companyAccount: true })
    expect(await whoIs(before)).toBeUndefined()
  })

  it('🔴 turning company sign-in off, or changing the company, ends company sessions at once', async () => {
    const email = newEmail()
    await insertOwnAccount(db, { email, password: PASSWORD })
    const own = (await signIn(email)).token
    for (const [issuer, clientId] of [
      ['', ''],
      ['https://other.example.com', 'studio'],
    ]) {
      const { token } = await company(kimAt(newEmail()))
      vi.stubEnv('OIDC_ISSUER', issuer)
      vi.stubEnv('OIDC_CLIENT_ID', clientId)
      expect(await whoIs(token)).toBeUndefined()
      expect(await whoIs(own)).toMatchObject({ email })
      vi.stubEnv('OIDC_ISSUER', idp.issuer)
      vi.stubEnv('OIDC_CLIENT_ID', idp.clientId)
      expect(await whoIs(token)).toBeUndefined()
    }
  })

  it('a link on another site does not move someone signed in to their company account', async () => {
    const { token } = await company(kimAt(newEmail()))
    const from = (site: string, cookie?: string) =>
      send('GET', '/api/oidc/login', {
        route: routes.login,
        cookie,
        headers: { 'sec-fetch-site': site },
      }).then((r) => String(r.event.node.res.getHeader('location')))
    expect(await from('cross-site', token)).toBe('/login')
    expect(await from('same-origin', token)).toContain(idp.issuer)
    expect(await from('cross-site')).toContain(idp.issuer)
  })

  it('two people at an address who leave together leave no invitation behind', async () => {
    const email = newEmail()
    await insertOwnAccount(db, { email, password: PASSWORD })
    const own = (await signIn(email)).token
    const c = await company(kimAt(email))
    const { team } = await invitation(email)
    await Promise.all([
      post('delete-user', c.token),
      post('delete-user', own, { password: PASSWORD }),
    ])
    expect(await waiting(team)).toEqual([])
  })

  it('the operator passes an invitation on without making an own account', async () => {
    const { makeOperatorLink } = await import('./operator-link')
    const email = newEmail()
    await invitation(email)
    const link = await makeOperatorLink(db, ORIGIN, { email, purpose: 'company-invitation' })
    expect(link).toMatch(/\/invitations\/[\w-]{43}$/)
    expect(await peopleAt(email)).toEqual([])
  })

  it('signing out ends only this session', async () => {
    const { token } = await company(kimAt(newEmail()))
    expect((await post('sign-out', token)).status).toBe(200)
    expect(await whoIs(token)).toBeUndefined()
  })

  describe('a sign-in that does not go through leads back to the page', () => {
    const outcome = async (query: string, state?: string) => {
      const r = await send('GET', `/api/oidc/callback?${query}`, {
        route: routes.callback,
        headers: state ? { cookie: `${STATE_COOKIE}=${state}` } : {},
      })
      expect(r.token).toBeUndefined()
      return String(r.event.node.res.getHeader('location'))
    }

    it('says that the company account may not use this Studio', async () => {
      vi.stubEnv('OIDC_ALLOWED_EMAIL_DOMAINS', 'sortsol.example')
      const c = await company(kimAt(newEmail()))
      expect(c.to).toBe('/login?company=not_allowed&redirect=%2Forgs%2Fsonic')
      expect(c.token).toBeUndefined()
      vi.stubEnv('OIDC_ALLOWED_EMAIL_DOMAINS', '')
      vi.stubEnv('OIDC_JIT', 'off')
      expect((await company(kimAt(newEmail()))).to).toBe(
        '/login?company=not_allowed&redirect=%2Forgs%2Fsonic',
      )
      vi.stubEnv('OIDC_JIT', 'on')
      const email = newEmail()
      const { sub } = await company(kimAt(email))
      await db
        .update(schema.appUser)
        .set({ disabledAt: new Date() })
        .where(eq(schema.appUser.email, email))
      expect((await company(kimAt(email), { sub })).to).toBe(
        '/login?company=not_allowed&redirect=%2Forgs%2Fsonic',
      )
    })

    it('tells cancelled, expired and broken apart, and shows no reason from outside', async () => {
      const answer = async (error: string) => {
        const { state } = await begin()
        return outcome(`error=${error}&state=${state}`, state)
      }
      expect(await answer('access_denied')).toBe(
        '/login?company=cancelled&redirect=%2Forgs%2Fsonic',
      )
      expect(await answer('%0Aforged%C2%9B')).toBe(
        '/login?company=unavailable&redirect=%2Forgs%2Fsonic',
      )
      const { state } = await begin()
      expect(await outcome(`code=abc&state=${state}`)).toBe('/login?company=expired')
      expect(await outcome('code=abc&state=forged', 'forged')).toBe('/login?company=expired')
      expect(vi.mocked(console.warn).mock.calls.flat().join('')).not.toContain('forged')
    })

    it('keeps the page the person was going to when the company does not answer', async () => {
      vi.stubEnv('OIDC_ISSUER', 'http://127.0.0.1:9')
      expect((await begin('/orgs/sonic')).to).toBe(
        '/login?company=unavailable&redirect=%2Forgs%2Fsonic',
      )
      expect((await begin('//evil.example')).to).toBe('/login?company=unavailable')
    })
  })

  it('does not exist when it is not set up', async () => {
    vi.stubEnv('OIDC_ISSUER', '')
    vi.stubEnv('OIDC_CLIENT_ID', '')
    for (const name of ['login', 'callback', 'session'])
      expect((await send('GET', `/api/oidc/${name}`, { route: routes[name] })).status).toBe(404)
  })
})
