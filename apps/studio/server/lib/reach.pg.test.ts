import { randomUUID } from 'node:crypto'
import { and, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Role } from '~~/utils/roles'
import {
  acceptInvitation,
  changeMemberRole,
  createInvitation,
  createOrganization,
  declineInvitation,
  getOrganization,
  leaveOrganization,
  listInvitations,
  listOrganizations,
  LocalOrgError,
  previewInvitation,
  removeMember,
  type Actor,
} from './local-orgs'
import {
  brandsOf,
  everyone,
  liveKeysOf,
  pageOf,
  roleOn,
  setBrandRole,
  setClientRole,
} from './people'

// Access to single clients and brands, against a real Postgres: how it is given, what the
// person then sees of the team, and that all of it ends when they go.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}

type Db = typeof import('~~/server/db').db
let db: Db
let schema: typeof import('~~/server/db/schema')
const orgIds: string[] = []
const userIds: string[] = []

const code = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: unknown) =>
      e instanceof LocalOrgError
        ? e.code
        : ((e as { statusCode?: number }).statusCode ?? String(e)),
  )
const as = (a: Actor) =>
  ({
    context: { auth: { sub: a.id, email: a.email } },
    node: { req: { headers: {}, socket: {} } },
  }) as never
const verified = (u: Actor) => ({ id: u.id, email: u.email ?? null, emailVerified: true })
const strict = { requireEmailVerified: true }

describe.skipIf(!DATABASE_URL)('access to chosen clients and brands (real Postgres)', () => {
  let orgId: string
  let owner: Actor
  let guest: Actor
  let client: string
  let otherClient: string
  let brand: { id: string; name: string }
  let second: { id: string; name: string }
  let loose: { id: string; name: string }

  async function user(name: string): Promise<Actor> {
    const id = randomUUID()
    const email = `${id.slice(0, 8)}@example.com`
    userIds.push(id)
    await db.insert(schema.appUser).values({ id, email, name, emailVerified: true })
    return { id, email }
  }
  const actions = async () =>
    (
      await db
        .select({ action: schema.auditLog.action })
        .from(schema.auditLog)
        .where(eq(schema.auditLog.organizationId, orgId))
        .orderBy(schema.auditLog.createdAt)
    ).map((r) => r.action)
  const invite = (input: { role: Role; clientIds?: string[]; projectIds?: string[] }, to = guest) =>
    createInvitation(db, owner, orgId, { email: to.email!, ...input })
  const join = async (input: Parameters<typeof invite>[0], who = guest) =>
    acceptInvitation(db, verified(who), (await invite(input, who)).token, strict)
  const person = async (id: string) =>
    (await everyone(db, as(owner), orgId)).find((p) => p.userId === id)

  beforeAll(async () => {
    vi.stubEnv('AUTH_MODE', 'local')
    vi.stubEnv('AUTHORIZER', 'local')
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
  })

  beforeEach(async () => {
    owner = await user('Bo Basalt')
    guest = await user('Gry Granit')
    orgId = (
      await createOrganization(db, owner, {
        name: 'Acme',
        slug: `reach-${randomUUID().slice(0, 8)}`,
      })
    ).id
    orgIds.push(orgId)
    const clients = await db
      .insert(schema.client)
      .values([
        { organizationId: orgId, name: 'Perron Nord' },
        { organizationId: orgId, name: 'Skifer' },
      ])
      .returning()
    ;[client, otherClient] = clients.map((c) => c.id) as [string, string]
    const brands = await db
      .insert(schema.project)
      .values([
        { organizationId: orgId, slug: 'a', name: 'Alpha', clientId: client },
        { organizationId: orgId, slug: 'b', name: 'Beta', clientId: otherClient },
        { organizationId: orgId, slug: 'c', name: 'Gamma' },
      ])
      .returning({ id: schema.project.id, name: schema.project.name })
    ;[brand, second, loose] = brands as [typeof brand, typeof brand, typeof brand]
  })

  afterAll(async () => {
    vi.unstubAllEnvs()
    if (!db) return
    await db.delete(schema.auditLog).where(inArray(schema.auditLog.organizationId, orgIds))
    await db.delete(schema.project).where(inArray(schema.project.organizationId, orgIds))
    await db.delete(schema.orgMember).where(inArray(schema.orgMember.organizationId, orgIds))
    await db.delete(schema.organization).where(inArray(schema.organization.id, orgIds))
    await db.delete(schema.appUser).where(inArray(schema.appUser.id, userIds))
    await db.$client.end()
  })

  describe('an invitation to chosen clients or brands', () => {
    it('gives exactly those, and no role in the team', async () => {
      expect(await join({ role: 'editor', clientIds: [client] })).toEqual({
        organizationId: orgId,
        role: 'editor',
      })
      const p = (await person(guest.id))!
      expect(p).toMatchObject({
        role: null,
        clients: [{ id: client, name: 'Perron Nord', role: 'editor' }],
        brands: [],
      })
      expect((await brandsOf(db, orgId, p)).map((b) => [b.name, b.role, b.source])).toEqual([
        ['Alpha', 'editor', 'client'],
      ])
    })

    it('🔴 refuses an empty choice, both kinds, an owner of a client, and what another team has', async () => {
      const other = await createOrganization(db, owner, {
        name: 'Other',
        slug: `reach-${randomUUID().slice(0, 8)}`,
      })
      orgIds.push(other.id)
      const [theirs] = await db
        .insert(schema.client)
        .values({ organizationId: other.id, name: 'Theirs' })
        .returning()
      expect(await code(invite({ role: 'viewer', clientIds: [] }))).toBe('invalid_input')
      expect(await code(invite({ role: 'viewer', projectIds: [] }))).toBe('invalid_input')
      expect(
        await code(invite({ role: 'viewer', clientIds: [client], projectIds: [brand.id] })),
      ).toBe('invalid_input')
      expect(await code(invite({ role: 'owner', clientIds: [client] }))).toBe('invalid_input')
      expect(await code(invite({ role: 'viewer', clientIds: [theirs!.id] }))).toBe('not_found')
      expect(await code(invite({ role: 'viewer', clientIds: [client, theirs!.id] }))).toBe(
        'not_found',
      )
    })

    it('gives what is left when one of them is deleted, and nothing when all are', async () => {
      const both = await invite({ role: 'viewer', projectIds: [brand.id, loose.id] })
      await db.delete(schema.project).where(eq(schema.project.id, brand.id))
      await acceptInvitation(db, verified(guest), both.token, strict)
      expect((await person(guest.id))!.brands.map((b) => b.name)).toEqual(['Gamma'])

      const late = await user('Ask Agat')
      const one = await invite({ role: 'viewer', projectIds: [second.id] }, late)
      await db.delete(schema.project).where(eq(schema.project.id, second.id))
      expect(await previewInvitation(db, one.token)).toBeNull()
      expect(await code(acceptInvitation(db, verified(late), one.token, strict))).toBe(
        'invitation_invalid',
      )
      expect(await person(late.id)).toBeUndefined()
    })

    it('never lowers what the person has', async () => {
      await join({ role: 'owner', projectIds: [brand.id] })
      await join({ role: 'viewer', projectIds: [brand.id] })
      await join({ role: 'editor', clientIds: [client] })
      await join({ role: 'viewer', clientIds: [client] })
      expect(await person(guest.id)).toMatchObject({
        clients: [{ role: 'editor' }],
        brands: [{ role: 'owner' }],
      })
    })

    it('is listed for the owner with names, and shown to the person without an address', async () => {
      const { token } = await invite({ role: 'editor', clientIds: [client, otherClient] })
      const [listed] = await listInvitations(db, owner, orgId)
      expect(listed!.clients.toSorted()).toEqual(['Perron Nord', 'Skifer'])
      const shown = await previewInvitation(db, token)
      expect(shown).toMatchObject({
        organizationName: 'Acme',
        role: 'editor',
        invitedBy: 'Bo Basalt',
        brands: [],
      })
      expect(JSON.stringify(shown)).not.toContain('@')
      expect(await previewInvitation(db, 'wrong')).toBeNull()
    })
  })

  describe('saying no', () => {
    it('ends the invitation for good, tells the owner, and leaves room for a new one', async () => {
      const first = await invite({ role: 'viewer' })
      await declineInvitation(db, verified(guest), first.token, strict)
      expect(await listInvitations(db, owner, orgId)).toEqual([])
      expect(await code(acceptInvitation(db, verified(guest), first.token, strict))).toBe(
        'invitation_invalid',
      )
      expect(await code(declineInvitation(db, verified(guest), first.token, strict))).toBe(
        'invitation_invalid',
      )
      expect(await actions()).toContain('member.invite_declined')
      expect(await join({ role: 'viewer' })).toMatchObject({ role: 'viewer' })
    })

    it('🔴 cannot be done by somebody else with the link', async () => {
      const { token } = await invite({ role: 'viewer' })
      const other = await user('Flo Flint')
      expect(await code(declineInvitation(db, verified(other), token, strict))).toBe(
        'invitation_invalid',
      )
      expect(await listInvitations(db, owner, orgId)).toHaveLength(1)
    })
  })

  describe('what such a person sees of the team', () => {
    it('the name, and neither a role nor the others', async () => {
      await join({ role: 'viewer', projectIds: [brand.id] })
      expect(await listOrganizations(db, guest.id)).toEqual([
        expect.objectContaining({ id: orgId, name: 'Acme', role: null }),
      ])
      expect(await getOrganization(db, guest.id, { id: orgId })).toMatchObject({ role: null })
      expect(await code(listInvitations(db, guest, orgId))).toBe('not_found')
      expect(await code(removeMember(db, guest, orgId, owner.id))).toBe('not_found')
    })
  })

  describe('changing it', () => {
    it('takes the whole team away and keeps the clients', async () => {
      await join({ role: 'editor' })
      expect(await code(changeMemberRole(db, owner, orgId, guest.id, null))).toBe('no_reach')
      await setClientRole(db, as(owner), {
        orgId,
        clientId: client,
        userId: guest.id,
        role: 'viewer',
      })
      await changeMemberRole(db, owner, orgId, guest.id, null)
      const p = (await person(guest.id))!
      expect(p).toMatchObject({ role: null, clients: [{ role: 'viewer' }] })
      await changeMemberRole(db, owner, orgId, guest.id, 'editor')
      expect((await person(guest.id))!.role).toBe('editor')
    })

    it('🔴 not for the last owner', async () => {
      await setClientRole(db, as(owner), {
        orgId,
        clientId: client,
        userId: owner.id,
        role: 'viewer',
      })
      expect(await code(changeMemberRole(db, owner, orgId, owner.id, null))).toBe('last_owner')
    })

    it('gives, changes and takes a client and a brand, with a line in the activity each time', async () => {
      await join({ role: 'viewer', clientIds: [client] })
      const before = (await actions()).length
      const set = { orgId, userId: guest.id }
      await setClientRole(db, as(owner), { ...set, clientId: client, role: 'editor' })
      await setClientRole(db, as(owner), { ...set, clientId: client, role: 'editor' })
      await setBrandRole(db, as(owner), { ...set, brand: loose, role: 'owner' })
      await setClientRole(db, as(owner), { ...set, clientId: client, role: null })
      expect(await person(guest.id)).toMatchObject({
        clients: [],
        brands: [{ name: 'Gamma', role: 'owner' }],
      })
      expect((await actions()).slice(before)).toEqual([
        'client.access_changed',
        'project.member.added',
        'client.access_changed',
      ])
    })

    it('🔴 cannot give a stranger anything, nor a client of another team', async () => {
      const stranger = await user('Siv Silex')
      const give = (userId: string, clientId: string) =>
        setClientRole(db, as(owner), { orgId, clientId, userId, role: 'viewer' })
      expect(await code(give(stranger.id, client))).toBe(404)
      await join({ role: 'viewer' })
      expect(await code(give(guest.id, randomUUID()))).toBe(404)
      expect(
        await code(
          setBrandRole(db, as(owner), { orgId, brand, userId: stranger.id, role: 'viewer' }),
        ),
      ).toBe(404)
    })
  })

  describe('🔴 going ends everything in the team', () => {
    it.each(['removed', 'left'] as const)('%s', async (how) => {
      await join({ role: 'editor' })
      const set = { orgId, userId: guest.id }
      await setClientRole(db, as(owner), { ...set, clientId: client, role: 'viewer' })
      await setBrandRole(db, as(owner), { ...set, brand: loose, role: 'owner' })
      const waiting = await invite({ role: 'editor' })

      if (how === 'removed') await removeMember(db, owner, orgId, guest.id)
      else await leaveOrganization(db, guest, orgId)

      expect(await person(guest.id)).toBeUndefined()
      expect(await listOrganizations(db, guest.id)).toEqual([])
      expect(await code(acceptInvitation(db, verified(guest), waiting.token, strict))).toBe(
        'invitation_invalid',
      )
      for (const table of [schema.clientMember, schema.projectMember]) {
        expect(await db.$count(table, eq(table.userId, guest.id))).toBe(0)
      }
      expect(await actions()).toEqual(
        expect.arrayContaining([
          'client.access_changed',
          'project.member.removed',
          how === 'removed' ? 'member.removed' : 'member.left',
        ]),
      )
    })

    it('also for someone with one brand only, and leaves other teams alone', async () => {
      const other = await createOrganization(db, guest, {
        name: 'Own',
        slug: `reach-${randomUUID().slice(0, 8)}`,
      })
      orgIds.push(other.id)
      await join({ role: 'viewer', projectIds: [brand.id] })
      await removeMember(db, owner, orgId, guest.id)
      expect((await listOrganizations(db, guest.id)).map((o) => o.id)).toEqual([other.id])
    })
  })

  it('lists the live keys a person made, not test keys, stopped ones or those of others', async () => {
    const key = (over: Partial<typeof schema.apiKey.$inferInsert>) => ({
      projectId: brand.id,
      keyHash: `h-${randomUUID()}`,
      keyPrefix: 'pk_',
      createdBy: guest.id,
      name: 'Website',
      ...over,
    })
    await db
      .insert(schema.apiKey)
      .values([
        key({}),
        key({ environment: 'test', name: 'Draft' }),
        key({ revokedAt: new Date(), name: 'Old' }),
        key({ createdBy: owner.id, name: 'Other' }),
      ])
    expect((await liveKeysOf(db, orgId, guest.id)).map((k) => k.name)).toEqual(['Website'])
    await db
      .delete(schema.apiKey)
      .where(and(eq(schema.apiKey.projectId, brand.id), eq(schema.apiKey.keyPrefix, 'pk_')))
  })

  it('ends in the team they leave and nowhere else', async () => {
    await join({ role: 'viewer', clientIds: [client] })
    const other = await createOrganization(db, owner, {
      name: 'Other',
      slug: `reach-${randomUUID().slice(0, 8)}`,
    })
    orgIds.push(other.id)
    const [there] = await db
      .insert(schema.client)
      .values({ organizationId: other.id, name: 'Gnejs' })
      .returning()
    const [brandThere] = await db
      .insert(schema.project)
      .values({ organizationId: other.id, slug: 'there', name: 'There' })
      .returning()
    await db
      .insert(schema.clientMember)
      .values({ clientId: there!.id, userId: guest.id, role: 'editor' })
    await db
      .insert(schema.projectMember)
      .values({ projectId: brandThere!.id, userId: guest.id, role: 'editor' })
    expect((await person(guest.id))?.clients.map((c) => c.name)).toEqual(['Perron Nord'])

    await removeMember(db, owner, orgId, guest.id)
    const left = await db
      .select({ clientId: schema.clientMember.clientId })
      .from(schema.clientMember)
      .where(eq(schema.clientMember.userId, guest.id))
    expect(left).toEqual([{ clientId: there!.id }])
    const leftBrands = await db
      .select({ projectId: schema.projectMember.projectId })
      .from(schema.projectMember)
      .where(eq(schema.projectMember.userId, guest.id))
    expect(leftBrands).toEqual([{ projectId: brandThere!.id }])
  })

  it('is in the file with the person’s own data', async () => {
    await join({ role: 'viewer', clientIds: [client] })
    const { ownIdentityExport } = await import('./own-identity-export')
    const mine = await ownIdentityExport(db, guest.id, 60_000)
    expect(mine.clients).toMatchObject([
      { id: client, name: 'Perron Nord', role: 'viewer', memberEmail: guest.email },
    ])
    expect((await ownIdentityExport(db, owner.id, 60_000)).clients).toEqual([])
  })
})

describe('roleOn', () => {
  const on = { id: 'b', clientId: 'c' }
  it.each([
    ['the highest wins', 'viewer', 'editor', 'viewer', { role: 'editor', source: 'client' }],
    ['the brand is named when it gives the same', 'editor', null, 'editor', { source: 'brand' }],
    ['the team', 'owner', 'viewer', null, { role: 'owner', source: 'team', own: null }],
  ] as const)('%s', (_n, role, client, brand, expected) => {
    expect(
      roleOn(
        {
          role,
          clients: client ? [{ id: 'c', name: 'C', role: client }] : [],
          brands: brand ? [{ id: 'b', name: 'B', role: brand }] : [],
        },
        on,
      ),
    ).toMatchObject(expected)
  })

  it('is null for a brand of another client', () => {
    const person = {
      role: null,
      clients: [{ id: 'x', name: 'X', role: 'editor' as const }],
      brands: [],
    }
    expect(roleOn(person, on)).toBeNull()
    expect(roleOn(person, { id: 'b', clientId: null })).toBeNull()
  })
})

describe('pageOf', () => {
  const all = Array.from({ length: 120 }, (_, i) => ({
    name: `Person ${i}`,
    email: `p${i}@example.com`,
  })) as never[]

  it('gives 50 at a time', () => {
    expect(pageOf(all, '', 1)).toMatchObject({ total: 120, pageSize: 50 })
    expect(pageOf(all, '', 1).people).toHaveLength(50)
    expect(pageOf(all, '', 3).people).toHaveLength(20)
    expect(pageOf(all, '', 9).people).toEqual([])
  })

  it('finds every word, in the name or the address', () => {
    expect(pageOf(all, '119 PERSON', 1)).toMatchObject({
      total: 1,
      people: [{ name: 'Person 119' }],
    })
    expect(pageOf(all, 'p7@', 1).total).toBe(1)
    expect(pageOf(all, 'nobody', 1).total).toBe(0)
  })
})
