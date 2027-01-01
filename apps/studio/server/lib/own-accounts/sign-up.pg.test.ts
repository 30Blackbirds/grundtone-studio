import { randomUUID } from 'node:crypto'
import { and, eq, inArray } from 'drizzle-orm'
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

// Making accounts in AUTH_MODE=local: the first owner, sign-up and invitations,
// against a REAL Postgres and the real routes. Only the mail server is replaced.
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

const PASSWORD = 'kool-thing-again'
const OTHER_PASSWORD = 'teenage-riot-again'

let db: typeof import('~~/server/db').db
let schema: typeof import('~~/server/db/schema')
let orgs: typeof import('../local-orgs')
let membership: typeof import('../org-membership-local')
let owner: typeof import('./first-owner')
let operator: typeof import('./operator-link')
const emails: string[] = []
const orgIds: string[] = []

const address = (who: string) => {
  const email = `${who}-${randomUUID().slice(0, 8)}@example.com`
  emails.push(email)
  return email
}
const slug = () => `band-${randomUUID().slice(0, 8)}`
const signUp = (email: string, over: object = {}, sent: Sent = {}) =>
  send('POST', 'sign-up/email', {
    body: { name: 'Lydia Lunch', email, ...over },
    ...sent,
  })
const signIn = (email: string, password = PASSWORD) =>
  send('POST', 'sign-in/email', { body: { email, password } })
const sentTo = (email: string) => mails.filter((m) => m.to === email)
const person = async (email: string) =>
  (await db.select().from(schema.localUser).where(eq(schema.localUser.email, email)))[0]

function takeApart(text: string) {
  const url = new URL(/https?:\S+/.exec(text)![0])
  const params = new URLSearchParams(url.hash.slice(1))
  return { url, next: params.get('next'), token: params.get('token')! }
}
async function mailTo(email: string, count = 1) {
  await vi.waitFor(() => expect(sentTo(email)).toHaveLength(count))
  return takeApart(sentTo(email).at(-1)!.text)
}
const choose = (token: string, newPassword = PASSWORD) =>
  send('POST', 'reset-password', { body: { token, newPassword } })

/** A Studio with an owner who has chosen a password, made as an operator does. */
async function team() {
  const email = address('kim')
  const made = await owner.makeOwner(db, ORIGIN, {
    email,
    orgSlug: slug(),
    orgName: 'Sonic Youth',
    personName: 'Kim Gordon',
  })
  orgIds.push(made.organizationId)
  await choose(takeApart(made.link!).token)
  const id = (await person(email))!.id
  return { id, email, orgId: made.organizationId }
}
const invite = (t: { id: string; orgId: string }, email: string, now?: Date) =>
  orgs.createInvitation(db, { id: t.id }, t.orgId, { email, role: 'viewer' }, now)
async function projectInvite(t: { id: string; orgId: string }, email: string, over: object = {}) {
  const [project] = await db
    .insert(schema.project)
    .values({ organizationId: t.orgId, name: 'Goo', slug: slug(), createdBy: t.id } as never)
    .returning()
  const [row] = await db
    .insert(schema.projectInvitation)
    .values({
      projectId: project!.id,
      email,
      role: 'editor',
      invitedBy: t.id,
      expiresAt: new Date(Date.now() + 60_000),
      ...over,
    })
    .returning()
  return `/invitations/project/${row!.id}`
}

const SLOW = { timeout: 60_000 }

describe.skipIf(!DATABASE_URL)('own accounts: making them (real Postgres)', SLOW, () => {
  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('createError', createError)
    vi.stubGlobal('getRequestIP', getRequestIP)
    vi.stubGlobal('getRequestHeader', getRequestHeader)
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    orgs = await import('../local-orgs')
    membership = await import('../org-membership-local')
    owner = await import('./first-owner')
    operator = await import('./operator-link')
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
      await db.delete(schema.project).where(inArray(schema.project.organizationId, orgIds))
      await db.delete(schema.auditLog).where(inArray(schema.auditLog.organizationId, orgIds))
      await db.delete(schema.orgMember).where(inArray(schema.orgMember.organizationId, orgIds))
      await db.delete(schema.organization).where(inArray(schema.organization.id, orgIds))
    }
    if (emails.length) await db.delete(schema.appUser).where(inArray(schema.appUser.email, emails))
    await db.$client.end()
  })

  it('from nothing: the operator makes the owner, who invites someone, who joins', async () => {
    const kim = await team()
    const kimSignIn = await signIn(kim.email)
    expect(kimSignIn.status).toBe(200)

    const email = address('lydia')
    const request = await send('GET', 'get-session', { cookie: kimSignIn.token })
    const invited = await membership.inviteMemberLocal(db, request.event, kim.orgId, {
      email,
      role: 'viewer',
    })
    expect(invited.emailSent).toBe(true)
    const page = (await mailTo(email)).url.pathname

    expect(await signUp(email, { callbackURL: page })).toMatchObject({
      status: 200,
      body: { status: true },
      token: undefined,
    })
    const link = await mailTo(email, 2)
    expect(link.url.pathname).toBe('/reset-password')
    expect(link.next).toBe(page)
    expect((await choose(link.token)).status).toBe(200)

    const lydia = await signIn(email)
    expect(lydia).toMatchObject({ status: 200, body: { user: { name: 'Lydia Lunch' } } })
    // Making the account gave no access; accepting the invitation does.
    const { event } = await send('GET', 'get-session', { cookie: lydia.token })
    expect(await orgs.listOrganizations(db, (await person(email))!.id)).toHaveLength(0)
    await membership.acceptInvitationLocal(db, event, page.split('/').at(-1)!)
    expect(await orgs.listOrganizations(db, (await person(email))!.id)).toMatchObject([
      { id: kim.orgId },
    ])
  })

  it('nobody makes an account without an open invitation to that address', async () => {
    const kim = await team()
    const email = address('stranger')
    const theirs = await invite(kim, address('lydia'))
    const expired = await invite(kim, address('old'), new Date(Date.now() - 8 * 24 * 3600_000))
    const withdrawnFor = address('withdrawn')
    const withdrawn = await invite(kim, withdrawnFor)
    await orgs.revokeInvitation(db, { id: kim.id }, kim.orgId, withdrawn.id)
    const closed = [
      undefined,
      '/dashboard',
      '/invitations/',
      `/invitations/${randomUUID()}`,
      `/invitations/project/${randomUUID()}`,
      '/invitations/project/not-an-id',
      `/invitations/${expired.token}`,
      `/invitations/${withdrawn.token}`,
      await projectInvite(kim, email, { status: 'declined' }),
      await projectInvite(kim, email, { expiresAt: new Date(Date.now() - 1000) }),
      `//evil.example.net/invitations/${theirs.token}`,
    ]
    for (const callbackURL of closed)
      expect(await signUp(email, { callbackURL }).then((r) => r.code), callbackURL).toBe(
        'sign_up_closed',
      )
    expect(await person(email)).toBeUndefined()
  }, 60_000)

  it('an invitation is good for its own address only', async () => {
    const kim = await team()
    const email = address('stranger')
    const { token } = await invite(kim, address('lydia'))
    const callbackURL = `/invitations/${token}`
    expect((await signUp(email, { callbackURL })).code).toBe('sign_up_other_address')
    expect(await person(email)).toBeUndefined()
  })

  it('an invitation to one project is enough, whatever the case of the address', async () => {
    const kim = await team()
    const email = address('thurston')
    const callbackURL = await projectInvite(kim, email.toUpperCase())
    expect((await signUp(email, { callbackURL })).status).toBe(200)
    expect((await mailTo(email)).next).toBe(callbackURL)
  })

  it('open sign-up needs no invitation, and gives no access', async () => {
    vi.stubEnv('SIGN_UP', 'open')
    const email = address('anyone')
    expect((await signUp(` ${email.toUpperCase()} `)).status).toBe(200)
    await choose((await mailTo(email)).token)
    expect((await signIn(email)).status).toBe(200)
    expect(await orgs.listOrganizations(db, (await person(email))!.id)).toHaveLength(0)
  })

  it('an address with an account gets the same answer, and the account does not change', async () => {
    vi.stubEnv('SIGN_UP', 'open')
    const email = address('kim')
    await insertOwnAccount(db, { email, password: PASSWORD })
    const before = await person(email)
    const known = await signUp(email, { name: 'Not Kim' })
    const unknown = await signUp(address('nobody'))
    expect(known.body).toEqual(unknown.body)
    expect(known.status).toBe(unknown.status)

    const mail = await mailTo(email)
    expect(mail.url.pathname).toBe('/login')
    expect(mail.token).toBeNull()
    expect(await person(email)).toEqual(before)
    expect((await signIn(email, OTHER_PASSWORD)).status).toBe(401)
    expect((await signIn(email)).status).toBe(200)
  })

  it('🔴 a sign-up stores no password, so signing in never tells whether the address was free', async () => {
    vi.stubEnv('SIGN_UP', 'open')
    const known = address('kim')
    await insertOwnAccount(db, { email: known, password: PASSWORD })
    const free = address('free')
    for (const email of [known, free]) {
      // Sent by hand: a password in the request is ignored.
      await signUp(email, { password: OTHER_PASSWORD })
      await mailTo(email)
    }
    const answers = [await signIn(known, OTHER_PASSWORD), await signIn(free, OTHER_PASSWORD)]
    expect(answers[0]!.status).toBe(401)
    expect(answers[1]!.status).toBe(401)
    expect(answers[1]!.body).toEqual(answers[0]!.body)
  })

  it('someone who signed up first with another address gets nothing from it', async () => {
    vi.stubEnv('SIGN_UP', 'open')
    const email = address('victim')
    await signUp(email, { name: 'A Stranger' })
    const first = await mailTo(email)
    await signUp(email, { name: 'Lydia Lunch' })
    const second = await mailTo(email, 2)
    // Asking for a confirmation leads to a password as well.
    await send('POST', 'send-verification-email', { body: { email } })
    expect((await mailTo(email, 3)).url.pathname).toBe('/reset-password')

    expect((await choose(first.token)).status).toBe(200)
    expect((await choose(second.token, OTHER_PASSWORD)).code).toBe('link_invalid')
    expect((await signIn(email)).body).toMatchObject({ user: { name: 'Lydia Lunch' } })
    // Once it is confirmed, nobody else can change the name.
    await signUp(email, { name: 'A Stranger' })
    await mailTo(email, 5)
    expect(await person(email)).toMatchObject({ name: 'Lydia Lunch' })
  })

  it('answers before it looks the address up or sends anything', async () => {
    vi.stubEnv('SIGN_UP', 'open')
    deliver.mockImplementation(() => new Promise(() => {}))
    expect((await signUp(address('slow'))).status).toBe(200)
  })

  it('two sign-ups at once make one person', async () => {
    vi.stubEnv('SIGN_UP', 'open')
    const email = address('twice')
    await Promise.all([signUp(email), signUp(email)])
    await vi.waitFor(() => expect(sentTo(email)).toHaveLength(2))
    const rows = await db.select().from(schema.appUser).where(eq(schema.appUser.email, email))
    expect(rows).toHaveLength(1)
  })

  it('a disabled person gets no e-mail and stays out', async () => {
    vi.stubEnv('SIGN_UP', 'open')
    const email = address('gone')
    const id = await insertOwnAccount(db, { email, password: PASSWORD, emailVerified: false })
    await db.update(schema.appUser).set({ disabledAt: new Date() }).where(eq(schema.appUser.id, id))
    expect((await signUp(email)).status).toBe(200)
    const control = address('control')
    await signUp(control)
    await mailTo(control)
    expect(sentTo(email)).toHaveLength(0)
    await expect(
      owner.makeOwner(db, ORIGIN, { email, orgSlug: slug(), orgName: 'X' }),
    ).rejects.toThrow('disabled')
  })

  it('refuses a missing name, another site and too many tries', async () => {
    vi.stubEnv('SIGN_UP', 'open')
    const email = address('refused')
    expect((await signUp(email, { name: ' ' })).status).toBe(400)
    expect(
      (await signUp(email, {}, { headers: { origin: 'https://evil.example.net' } })).status,
    ).toBe(403)
    expect(await person(email)).toBeUndefined()

    // A refused invitation counts too, so nobody can try addresses against one.
    vi.stubEnv('SIGN_UP', 'invite')
    const from = randomAddress()
    const tries = await Promise.all(
      Array.from({ length: 31 }, () => signUp(address('many'), {}, { address: from })),
    )
    expect(tries.filter((r) => r.status === 429)).toHaveLength(1)
  })

  it('without a mail server sign-up is closed, and one link from the operator does it all', async () => {
    vi.stubEnv('SMTP_HOST', '')
    const log = vi.spyOn(console, 'info').mockImplementation(() => {})
    const kim = await team()
    const email = address('lydia')
    const { event } = await send('GET', 'get-session', { cookie: (await signIn(kim.email)).token })
    const invited = await membership.inviteMemberLocal(db, event, kim.orgId, {
      email,
      role: 'viewer',
    })
    expect(invited.emailSent).toBe(false)
    expect(log).not.toHaveBeenCalled()
    log.mockRestore()
    expect((await signUp(email)).code).toBe('mail_unavailable')

    const text = await operator.makeOperatorLink(db, ORIGIN, { email, purpose: 'invitation' })
    const link = takeApart(text)
    expect(link.url.pathname).toBe('/reset-password')
    expect((await choose(link.token)).status).toBe(200)
    const lydia = await signIn(email)
    const request = await send('GET', 'get-session', { cookie: lydia.token })
    await membership.acceptInvitationLocal(db, request.event, link.next!.split('/').at(-1)!)
    expect(await orgs.listOrganizations(db, (await person(email))!.id)).toHaveLength(1)

    const [entry] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.organizationId, kim.orgId),
          eq(schema.auditLog.action, 'account.link_created'),
        ),
      )
    expect(entry).toMatchObject({ targetLabel: email, actorEmail: 'operator' })
    expect(JSON.stringify(entry)).not.toContain(link.token)
  })

  it('the operator link for an invitation: newest one, own page for a known person, else refused', async () => {
    const kim = await team()
    const make = (email: string) =>
      operator.makeOperatorLink(db, ORIGIN, { email, purpose: 'invitation' })
    const known = address('steve')
    await insertOwnAccount(db, { email: known, password: PASSWORD })
    const old = await invite(kim, known)
    const link = await make(known)
    expect(link).toMatch(/^https:\/\/studio\.example\.com\/invitations\/[\w-]{43}$/)
    expect(await orgs.findPendingInvitation(db, old.token)).toBeNull()
    const path = await projectInvite(kim, known)
    expect(await make(known)).toBe(ORIGIN + path)

    const nobody = address('nobody')
    await expect(make(nobody)).rejects.toThrow('no open invitation')
    expect(await person(nobody)).toBeUndefined()
  })

  it('the owner command: a known person keeps the password, a waiting one must choose anew', async () => {
    const known = address('kim')
    await insertOwnAccount(db, { email: known, password: PASSWORD })
    const orgSlug = slug()
    const make = (email: string, orgName?: string) =>
      owner.makeOwner(db, ORIGIN, { email, orgSlug, orgName })
    await expect(make(known)).rejects.toThrow('pass a name')
    const first = await make(known, 'Free Kitten')
    orgIds.push(first.organizationId)
    expect(first).toMatchObject({ created: true, link: null })
    expect((await signIn(known)).status).toBe(200)

    // Someone else may have made this account and know its password.
    const waiting = address('waiting')
    await insertOwnAccount(db, { email: waiting, password: OTHER_PASSWORD, emailVerified: false })
    const second = await make(waiting)
    expect(second).toMatchObject({ created: false, organizationId: first.organizationId })
    await choose(takeApart(second.link!).token)
    expect((await signIn(waiting, OTHER_PASSWORD)).status).toBe(401)
    expect((await signIn(waiting)).status).toBe(200)
    expect(
      await db
        .select({ role: schema.orgMember.role })
        .from(schema.orgMember)
        .where(eq(schema.orgMember.organizationId, first.organizationId)),
    ).toEqual([{ role: 'owner' }, { role: 'owner' }])
  })
})
