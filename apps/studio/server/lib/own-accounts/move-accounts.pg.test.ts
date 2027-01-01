import { randomUUID } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { eq, inArray } from 'drizzle-orm'
import { createError } from 'h3'
import postgres from 'postgres'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { send, stubOwnAccountsEnv } from '~~/tests/helpers/own-accounts-route'
import { moveAccounts, MoveAccountsError, readOldAccounts } from './move-accounts'

// From a separate Better Auth database, built here as the service builds it, to Studio's,
// both in a REAL Postgres. Signing in afterwards goes through the real route.
const DATABASE_URL = process.env.DATABASE_URL
const PASSWORD = 'i-love-rock-n-roll'

/** The service's tables; `name` turns a column name into the style the service uses. */
const oldTables = (name: (column: string) => string) => {
  const columns = (...all: [string, string][]) => all.map(([c, type]) => `"${name(c)}" ${type}`)
  return [
    [
      'user',
      ['id', 'text'],
      ['name', 'text'],
      ['email', 'text'],
      ['emailVerified', 'boolean'],
      ['image', 'text'],
      ['createdAt', 'timestamptz'],
      ['banned', 'boolean'],
      ['banExpires', 'timestamptz'],
    ],
    [
      'account',
      ['id', 'text'],
      ['userId', 'text'],
      ['accountId', 'text'],
      ['providerId', 'text'],
      ['password', 'text'],
    ],
    [
      'organization',
      ['id', 'text'],
      ['name', 'text'],
      ['slug', 'text'],
      ['createdAt', 'timestamptz'],
    ],
    [
      'member',
      ['id', 'text'],
      ['organizationId', 'text'],
      ['userId', 'text'],
      ['role', 'text'],
      ['createdAt', 'timestamptz'],
    ],
    [
      'invitation',
      ['id', 'text'],
      ['organizationId', 'text'],
      ['email', 'text'],
      ['role', 'text'],
      ['status', 'text'],
      ['expiresAt', 'timestamptz'],
      ['inviterId', 'text'],
    ],
  ].map(
    ([table, ...rest]) =>
      `create table "${table as string}" (${columns(...(rest as [string, string][])).join(', ')})`,
  )
}
const snake = (c: string) => c.replace(/[A-Z]/g, (l) => `_${l.toLowerCase()}`)

describe.skipIf(!DATABASE_URL)('moving accounts into Studio (real Postgres)', () => {
  let admin: postgres.Sql
  let db: typeof import('~~/server/db').db
  let schema: typeof import('~~/server/db/schema')
  const made: string[] = []
  const open: postgres.Sql[] = []
  const users: string[] = []
  const orgs: string[] = []

  /** An old database with one team of three people, and what a cell adds to it. */
  async function service(style: (c: string) => string = (c) => c) {
    const name = `old_auth_${randomUUID().replaceAll('-', '')}`
    // A schema of its own stands in for the database: making and dropping one is slow.
    await admin.unsafe(`create schema ${name}`)
    made.push(name)
    const sql = postgres(DATABASE_URL!, {
      max: 1,
      prepare: false,
      connection: { search_path: name },
    })
    open.push(sql)
    for (const statement of oldTables(style)) await sql.unsafe(statement)

    const add = (table: string, row: Record<string, unknown>) =>
      sql`insert into ${sql(table)} ${sql(Object.fromEntries(Object.entries(row).map(([k, v]) => [style(k), v])))}`
    const person = async (over: Record<string, unknown> = {}, password: string | null = null) => {
      const id = `old-${randomUUID()}`
      users.push(id)
      const email = `${id}@Example.com`
      await add('user', {
        id,
        name: 'Joan Jett',
        email,
        emailVerified: true,
        createdAt: new Date('2025-03-01'),
        ...over,
      })
      if (password)
        await add('account', {
          id: randomUUID(),
          userId: id,
          accountId: id,
          providerId: 'credential',
          password,
        })
      return { id, email: email.toLowerCase() }
    }
    const team = async () => {
      const id = `team-${randomUUID()}`
      orgs.push(id)
      await add('organization', {
        id,
        name: 'The Runaways',
        slug: id,
        createdAt: new Date('2025-03-01'),
      })
      return id
    }
    const member = (organizationId: string, userId: string, role: string) =>
      add('member', {
        id: randomUUID(),
        organizationId,
        userId,
        role,
        createdAt: new Date('2025-03-02'),
      })

    const org = await team()
    const owner = await person({}, await hashPassword(PASSWORD))
    const editor = await person({ emailVerified: false, name: null })
    const viewer = await person({}, '$2b$10$someotherkindofhash')
    await member(org, owner.id, 'manager')
    await member(org, editor.id, 'admin')
    await member(org, viewer.id, 'member,billing')
    return { sql, add, person, team, member, org, owner, editor, viewer }
  }
  const rolesIn = async (org: string) =>
    Object.fromEntries(
      (
        await db.select().from(schema.orgMember).where(eq(schema.orgMember.organizationId, org))
      ).map((m) => [m.userId, m.role]),
    )
  const personOf = async (id: string) =>
    (await db.select().from(schema.appUser).where(eq(schema.appUser.id, id)))[0]

  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('createError', createError)
    admin = postgres(DATABASE_URL!, { max: 1, onnotice: () => {} })
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
  })
  beforeEach(() => {
    stubOwnAccountsEnv()
  })
  afterEach(() => vi.unstubAllEnvs())
  afterAll(async () => {
    vi.unstubAllGlobals()
    for (const sql of open) await sql.end()
    if (orgs.length) {
      await db.delete(schema.auditLog).where(inArray(schema.auditLog.organizationId, orgs))
      await db.delete(schema.orgMember).where(inArray(schema.orgMember.organizationId, orgs))
      await db.delete(schema.organization).where(inArray(schema.organization.id, orgs))
    }
    if (users.length) await db.delete(schema.appUser).where(inArray(schema.appUser.id, users))
    for (const name of made) await admin.unsafe(`drop schema if exists ${name} cascade`)
    await admin?.end()
    await db?.$client.end()
  }, 60_000)

  it.each([
    ['userId', (c: string) => c],
    ['user_id', snake],
  ])('keeps ids, passwords and roles, from columns named like %s', async (_, style) => {
    const old = await service(style)
    const report = await moveAccounts(db, await readOldAccounts(old.sql))
    expect(report).toEqual({
      people: 3,
      passwords: 1,
      organizations: 1,
      members: 3,
      invitations: 0,
      alreadyHere: { people: 0, organizations: 0 },
      needPassword: expect.arrayContaining([old.editor.id, old.viewer.id]),
      withoutOwner: [],
    })
    expect(await rolesIn(old.org)).toEqual({
      [old.owner.id]: 'owner',
      [old.editor.id]: 'editor',
      [old.viewer.id]: 'viewer',
    })
    expect(await personOf(old.editor.id)).toMatchObject({
      email: old.editor.email,
      name: old.editor.email,
      emailVerified: false,
      disabledAt: null,
    })
    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.organizationId, old.org))
    expect(audit).toMatchObject({
      action: 'accounts.moved',
      actorEmail: 'operator',
      after: { people: 3, invitations: 0 },
    })
  })

  it('the old password opens a session for the same person', { timeout: 30_000 }, async () => {
    const old = await service()
    await moveAccounts(db, await readOldAccounts(old.sql))
    const signIn = (password: string) =>
      send('POST', 'sign-in/email', { body: { email: old.owner.email, password } })
    expect((await signIn('not-the-password')).status).toBe(401)
    const res = await signIn(PASSWORD)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ user: { id: old.owner.id } })
  })

  it('a dry run reports the same and saves nothing', async () => {
    const old = await service()
    const read = await readOldAccounts(old.sql)
    const dry = await moveAccounts(db, read, { dryRun: true })
    expect(await personOf(old.owner.id)).toBeUndefined()
    expect(await rolesIn(old.org)).toEqual({})
    expect(await moveAccounts(db, read)).toEqual(dry)
  })

  it('can run again: what Studio has is left alone, and what is new comes along', async () => {
    const old = await service()
    await moveAccounts(db, await readOldAccounts(old.sql))
    await db
      .update(schema.orgMember)
      .set({ role: 'viewer' })
      .where(eq(schema.orgMember.userId, old.editor.id))
    const late = await old.person()
    const report = await moveAccounts(db, await readOldAccounts(old.sql))
    expect(report).toMatchObject({
      people: 1,
      organizations: 0,
      members: 0,
      alreadyHere: { people: 3, organizations: 1 },
    })
    expect(await personOf(late.id)).toBeDefined()
    expect((await rolesIn(old.org))[old.editor.id]).toBe('viewer')
  })

  it("replaces Studio's copy of the roles, so nobody the service removed comes along", async () => {
    const old = await service()
    await db.insert(schema.orgMember).values([
      { organizationId: old.org, userId: 'removed', role: 'owner' },
      { organizationId: old.org, userId: old.viewer.id, role: 'owner' },
    ])
    await moveAccounts(db, await readOldAccounts(old.sql))
    expect(await rolesIn(old.org)).toEqual({
      [old.owner.id]: 'owner',
      [old.editor.id]: 'editor',
      [old.viewer.id]: 'viewer',
    })
  })

  it('keeps a banned person out, and lets in one whose ban is over', async () => {
    const old = await service()
    const out = await old.person({ banned: true })
    const over = await old.person({ banned: true, banExpires: new Date('2025-04-01') })
    const org = await old.team()
    await old.member(org, out.id, 'owner')
    const report = await moveAccounts(db, await readOldAccounts(old.sql))
    expect((await personOf(out.id))!.disabledAt).toBeInstanceOf(Date)
    expect((await personOf(over.id))!.disabledAt).toBeNull()
    expect(report.withoutOwner).toEqual([org])
    expect(report.needPassword).not.toContain(out.id)
  })

  it('an invitation that was sent still opens, and one that is over stays behind', async () => {
    const old = await service()
    const invitation = (over: Record<string, unknown>) => {
      const id = randomUUID()
      const row = {
        id,
        organizationId: old.org,
        email: 'Kim@Example.com',
        role: 'admin',
        status: 'pending',
        expiresAt: new Date(Date.now() + 86_400_000),
        inviterId: old.owner.id,
        ...over,
      }
      return old.add('invitation', row).then(() => id)
    }
    const waiting = await invitation({})
    await invitation({ status: 'canceled' })
    await invitation({ expiresAt: new Date('2025-04-01') })
    expect(await moveAccounts(db, await readOldAccounts(old.sql))).toMatchObject({ invitations: 1 })
    const { previewInvitation } = await import('../local-orgs')
    expect(await previewInvitation(db, waiting)).toMatchObject({ role: 'editor' })
  })

  it('refuses everything when two people would share an address, and names them by id', async () => {
    const old = await service()
    const double = await old.person({ email: old.owner.email.toUpperCase() })
    const read = await readOldAccounts(old.sql)
    const refused = moveAccounts(db, read)
    await expect(refused).rejects.toThrow(MoveAccountsError)
    await expect(refused).rejects.toThrow(
      `people ${old.owner.id} and ${double.id} have the same e-mail address`,
    )
    await expect(refused).rejects.not.toThrow('example.com')
    expect(await personOf(old.viewer.id)).toBeUndefined()
  })

  it('refuses a short name that another team in Studio has', async () => {
    const old = await service()
    const other = `team-${randomUUID()}`
    orgs.push(other)
    await db.insert(schema.organization).values({ id: other, name: 'Other', slug: old.org })
    await expect(moveAccounts(db, await readOldAccounts(old.sql))).rejects.toThrow(
      `organisations ${other} and ${old.org} have the same short name`,
    )
  })

  it('refuses a role it does not know, rather than giving one', async () => {
    const old = await service()
    const extra = await old.person()
    await old.member(old.org, extra.id, 'superuser')
    await expect(moveAccounts(db, await readOldAccounts(old.sql))).rejects.toThrow(
      `member ${extra.id} of organisation ${old.org} has a role Studio does not know`,
    )
    expect(await rolesIn(old.org)).toEqual({})
  })

  it('says so when the address is not that of the old service', async () => {
    const studio = postgres(DATABASE_URL!, { max: 1 })
    open.push(studio)
    await expect(readOldAccounts(studio)).rejects.toThrow('the old database has no table "user"')
  })

  it('cannot write to the old database', async () => {
    const old = await service()
    const begin = vi.spyOn(old.sql, 'begin')
    await readOldAccounts(old.sql)
    expect(begin.mock.calls[0]![0]).toBe('isolation level repeatable read read only')
  })
})
