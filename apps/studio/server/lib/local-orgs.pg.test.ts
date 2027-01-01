import { randomUUID } from 'node:crypto'
import { and, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  acceptInvitation,
  changeMemberRole,
  createInvitation,
  createOrganization,
  deleteOrganization,
  getOrganization,
  INVITATION_TTL_MS,
  leaveOrganization,
  listInvitations,
  listMembers,
  listOrganizations,
  LocalOrgError,
  MAX_PENDING_INVITATIONS,
  removeMember,
  renameOrganization,
  revokeInvitation,
  type Actor,
} from './local-orgs'
import type { Role } from '~~/utils/roles'

// Studio-owned organisations against a REAL Postgres. Denials and tenant
// isolation come first: they are what this module exists to guarantee.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}

type Db = typeof import('~~/server/db').db
let db: Db
let schema: typeof import('~~/server/db/schema')

const userIds: string[] = []
const orgIds: string[] = []

async function code(p: Promise<unknown>): Promise<string> {
  return p.then(
    () => 'ok',
    (e: unknown) => (e instanceof LocalOrgError ? e.code : `other:${String(e)}`),
  )
}

describe.skipIf(!DATABASE_URL)('local organisations (real Postgres)', () => {
  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
  })

  afterAll(async () => {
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

  async function user(email = `u-${randomUUID()}@example.com`): Promise<Actor> {
    const id = randomUUID()
    userIds.push(id)
    await db.insert(schema.appUser).values({ id, email, emailVerified: true })
    return { id, email }
  }

  /** An org with an owner and one member per extra role. */
  async function org(roles: Role[] = []) {
    const owner = await user()
    const o = await createOrganization(db, owner, {
      name: 'Acme',
      slug: `acme-${randomUUID().slice(0, 8)}`,
    })
    orgIds.push(o.id)
    const members: Record<string, Actor> = {}
    for (const role of roles) {
      const u = await user()
      await db.insert(schema.orgMember).values({ organizationId: o.id, userId: u.id, role })
      members[role] = u
    }
    return { org: o, owner, members }
  }

  const roleOf = async (orgId: string, userId: string) =>
    (await listMembers(db, { id: userId }, orgId).catch(() => [])).find((m) => m.userId === userId)
      ?.role

  describe('tenant isolation', () => {
    it('answers an outsider exactly as for an organisation that does not exist', async () => {
      const a = await org()
      const outsider = await user()
      const ghost = randomUUID()
      for (const orgId of [a.org.id, ghost]) {
        expect(await code(listMembers(db, outsider, orgId))).toBe('not_found')
        expect(await code(changeMemberRole(db, outsider, orgId, a.owner.id, 'viewer'))).toBe(
          'not_found',
        )
        expect(await code(removeMember(db, outsider, orgId, a.owner.id))).toBe('not_found')
        expect(await code(leaveOrganization(db, outsider, orgId))).toBe('not_found')
        expect(await code(deleteOrganization(db, outsider, orgId))).toBe('not_found')
        expect(
          await code(
            createInvitation(db, outsider, orgId, { email: 'x@example.com', role: 'viewer' }),
          ),
        ).toBe('not_found')
        expect(await code(listInvitations(db, outsider, orgId))).toBe('not_found')
      }
      expect(await getOrganization(db, outsider.id, { id: a.org.id })).toBeNull()
      expect(await getOrganization(db, outsider.id, { slug: a.org.slug })).toBeNull()
      expect(await listOrganizations(db, outsider.id)).toEqual([])
    })

    it("an owner of org A has no power in org B, even naming B's members", async () => {
      const a = await org()
      const b = await org(['viewer'])
      expect(await code(removeMember(db, a.owner, b.org.id, b.members.viewer!.id))).toBe(
        'not_found',
      )
      expect(await code(changeMemberRole(db, a.owner, b.org.id, b.owner.id, 'viewer'))).toBe(
        'not_found',
      )
      expect(await code(deleteOrganization(db, a.owner, b.org.id))).toBe('not_found')
      expect(await roleOf(b.org.id, b.owner.id)).toBe('owner')
      expect(await roleOf(b.org.id, b.members.viewer!.id)).toBe('viewer')
    })

    it('a member of org A cannot be reached through org B', async () => {
      const a = await org(['viewer'])
      const b = await org()
      expect(await code(removeMember(db, b.owner, b.org.id, a.members.viewer!.id))).toBe(
        'not_found',
      )
      expect(
        await code(changeMemberRole(db, b.owner, b.org.id, a.members.viewer!.id, 'editor')),
      ).toBe('not_found')
      expect(await roleOf(a.org.id, a.members.viewer!.id)).toBe('viewer')
    })

    it('an invitation of org B cannot be listed, revoked or found through org A', async () => {
      const a = await org()
      const b = await org()
      const inv = await createInvitation(db, b.owner, b.org.id, {
        email: 'x@example.com',
        role: 'viewer',
      })
      expect(await code(revokeInvitation(db, a.owner, a.org.id, inv.id))).toBe('not_found')
      expect((await listInvitations(db, a.owner, a.org.id)).map((i) => i.id)).not.toContain(inv.id)
      expect((await listInvitations(db, b.owner, b.org.id)).map((i) => i.id)).toContain(inv.id)
    })

    it("lists only the caller's own organisations and their own members", async () => {
      const a = await org(['viewer'])
      const b = await org(['editor'])
      expect((await listOrganizations(db, a.owner.id)).map((o) => o.id)).toEqual([a.org.id])
      const ids = (await listMembers(db, a.owner, a.org.id)).map((m) => m.userId)
      expect(ids.sort()).toEqual([a.owner.id, a.members.viewer!.id].sort())
      expect(ids).not.toContain(b.members.editor!.id)
    })

    it('accepting an invitation to B grants nothing in A', async () => {
      const a = await org()
      const b = await org()
      const u = await user('who@example.com')
      const inv = await createInvitation(db, b.owner, b.org.id, {
        email: 'who@example.com',
        role: 'editor',
      })
      await acceptInvitation(
        db,
        { ...u, emailVerified: true, email: 'who@example.com' },
        inv.token,
        {
          requireEmailVerified: true,
        },
      )
      expect(await roleOf(b.org.id, u.id)).toBe('editor')
      expect(await roleOf(a.org.id, u.id)).toBeUndefined()
    })
  })

  describe('who may change roles', () => {
    it.each(['viewer', 'editor'] as Role[])('a %s may not manage members', async (role) => {
      const o = await org([role])
      const actor = o.members[role]!
      const target = o.owner
      expect(await code(changeMemberRole(db, actor, o.org.id, target.id, 'viewer'))).toBe(
        'forbidden',
      )
      expect(await code(removeMember(db, actor, o.org.id, target.id))).toBe('forbidden')
      expect(
        await code(
          createInvitation(db, actor, o.org.id, { email: 'x@example.com', role: 'viewer' }),
        ),
      ).toBe('forbidden')
      expect(await code(listInvitations(db, actor, o.org.id))).toBe('forbidden')
      expect(await code(deleteOrganization(db, actor, o.org.id))).toBe('forbidden')
    })

    it('an owner can promote another owner and demote one (decision 2)', async () => {
      const o = await org(['viewer'])
      await changeMemberRole(db, o.owner, o.org.id, o.members.viewer!.id, 'owner')
      expect(await roleOf(o.org.id, o.members.viewer!.id)).toBe('owner')
      await changeMemberRole(db, o.members.viewer!, o.org.id, o.owner.id, 'viewer')
      expect(await roleOf(o.org.id, o.owner.id)).toBe('viewer')
    })

    it('refuses an unknown role and an unknown target', async () => {
      const o = await org()
      expect(await code(changeMemberRole(db, o.owner, o.org.id, o.owner.id, 'god' as Role))).toBe(
        'invalid_input',
      )
      expect(await code(changeMemberRole(db, o.owner, o.org.id, randomUUID(), 'viewer'))).toBe(
        'not_found',
      )
      expect(await code(removeMember(db, o.owner, o.org.id, randomUUID()))).toBe('not_found')
    })

    it('writes an audit row for each change, scoped to the org', async () => {
      const o = await org(['viewer'])
      await changeMemberRole(db, o.owner, o.org.id, o.members.viewer!.id, 'editor')
      await removeMember(db, o.owner, o.org.id, o.members.viewer!.id)
      const rows = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.organizationId, o.org.id))
      expect(rows.map((r) => r.action).sort()).toEqual([
        'member.removed',
        'member.role_changed',
        'organization.created',
      ])
      expect(rows.every((r) => r.actorUserId === o.owner.id)).toBe(true)
    })
  })

  describe('last-owner protection', () => {
    it('refuses to demote, remove or leave as the only owner', async () => {
      const o = await org(['viewer'])
      expect(await code(changeMemberRole(db, o.owner, o.org.id, o.owner.id, 'editor'))).toBe(
        'last_owner',
      )
      expect(await code(removeMember(db, o.owner, o.org.id, o.owner.id))).toBe('last_owner')
      expect(await code(leaveOrganization(db, o.owner, o.org.id))).toBe('last_owner')
      expect(await roleOf(o.org.id, o.owner.id)).toBe('owner')
    })

    it('allows it once another owner exists, and then protects the new last one', async () => {
      const o = await org(['viewer'])
      const second = o.members.viewer!
      await changeMemberRole(db, o.owner, o.org.id, second.id, 'owner')
      await leaveOrganization(db, o.owner, o.org.id)
      expect(await code(leaveOrganization(db, second, o.org.id))).toBe('last_owner')
    })

    it('does not count a disabled owner', async () => {
      const o = await org(['viewer'])
      const second = o.members.viewer!
      await changeMemberRole(db, o.owner, o.org.id, second.id, 'owner')
      await db
        .update(schema.appUser)
        .set({ disabledAt: new Date() })
        .where(eq(schema.appUser.id, second.id))
      // The only ENABLED owner is o.owner: they cannot go.
      expect(await code(leaveOrganization(db, o.owner, o.org.id))).toBe('last_owner')
      expect(await code(changeMemberRole(db, o.owner, o.org.id, o.owner.id, 'viewer'))).toBe(
        'last_owner',
      )
    })

    it('two owners demoting each other at the same time leave exactly one owner', async () => {
      const o = await org(['viewer'])
      const second = o.members.viewer!
      await changeMemberRole(db, o.owner, o.org.id, second.id, 'owner')
      const results = await Promise.all([
        code(changeMemberRole(db, o.owner, o.org.id, second.id, 'viewer')),
        code(changeMemberRole(db, second, o.org.id, o.owner.id, 'viewer')),
      ])
      expect(results.filter((r) => r === 'ok')).toHaveLength(1)
      // The loser is refused either because the winner already demoted them
      // (forbidden) or because they would be the last owner; never ok.
      expect(results.filter((r) => r === 'last_owner' || r === 'forbidden')).toHaveLength(1)
      const owners = (
        await listMembers(db, o.owner, o.org.id).catch(() => listMembers(db, second, o.org.id))
      ).filter((m) => m.role === 'owner')
      expect(owners).toHaveLength(1)
    })

    it('two owners leaving at the same time leave one owner', async () => {
      const o = await org(['viewer'])
      const second = o.members.viewer!
      await changeMemberRole(db, o.owner, o.org.id, second.id, 'owner')
      const results = await Promise.all([
        code(leaveOrganization(db, o.owner, o.org.id)),
        code(leaveOrganization(db, second, o.org.id)),
      ])
      expect(results.sort()).toEqual(['last_owner', 'ok'])
    })

    it('a non-owner leaving is never blocked', async () => {
      const o = await org(['viewer'])
      await leaveOrganization(db, o.members.viewer!, o.org.id)
      expect(await roleOf(o.org.id, o.members.viewer!.id)).toBeUndefined()
    })
  })

  describe('organisations', () => {
    it('makes the creator the owner and refuses a taken or malformed slug', async () => {
      const o = await org()
      expect((await getOrganization(db, o.owner.id, { id: o.org.id }))!.role).toBe('owner')
      expect(await code(createOrganization(db, o.owner, { name: 'X', slug: o.org.slug }))).toBe(
        'slug_taken',
      )
      for (const slug of ['', 'Has Space', 'UPPER', 'a/b', 'x'.repeat(101)]) {
        expect(await code(createOrganization(db, o.owner, { name: 'X', slug }))).toBe(
          'invalid_input',
        )
      }
      expect(await code(createOrganization(db, o.owner, { name: '  ', slug: 'ok-slug-1' }))).toBe(
        'invalid_input',
      )
    })

    it('two creations with one slug at once make one organisation', async () => {
      const a = await user()
      const b = await user()
      const slug = `race-${randomUUID().slice(0, 8)}`
      const results = await Promise.all([
        createOrganization(db, a, { name: 'A', slug }).then(
          (x) => (orgIds.push(x.id), 'ok'),
          (e: LocalOrgError) => e.code,
        ),
        createOrganization(db, b, { name: 'B', slug }).then(
          (x) => (orgIds.push(x.id), 'ok'),
          (e: LocalOrgError) => e.code,
        ),
      ])
      expect(results.sort()).toEqual(['ok', 'slug_taken'])
    })

    it('gets a new name from an owner only; the address stays and the log has both names', async () => {
      const o = await org(['editor'])
      const other = await org()
      const rename = (who: Actor) => code(renameOrganization(db, who, o.org.id, 'Theirs'))
      expect(await rename(o.members.editor!)).toBe('forbidden')
      expect(await rename(other.owner)).toBe('not_found')
      await renameOrganization(db, o.owner, o.org.id, 'The Runaways')
      await renameOrganization(db, o.owner, o.org.id, 'The Runaways')
      expect(await getOrganization(db, o.owner.id, { id: o.org.id })).toMatchObject({
        name: 'The Runaways',
        slug: o.org.slug,
      })
      const log = await db
        .select({ before: schema.auditLog.before, after: schema.auditLog.after })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.organizationId, o.org.id),
            eq(schema.auditLog.action, 'organization.updated'),
          ),
        )
      expect(log).toEqual([{ before: { name: 'Acme' }, after: { name: 'The Runaways' } }])
    })

    it('deleting needs an owner, refuses while projects exist, then removes members and revokes keys', async () => {
      const o = await org(['editor'])
      expect(await code(deleteOrganization(db, o.members.editor!, o.org.id))).toBe('forbidden')
      await db.insert(schema.project).values({ organizationId: o.org.id, slug: 'p', name: 'P' })
      expect(await code(deleteOrganization(db, o.owner, o.org.id))).toBe('org_not_empty')
      await db.delete(schema.project).where(eq(schema.project.organizationId, o.org.id))
      const [key] = await db
        .insert(schema.apiKey)
        .values({
          organizationId: o.org.id,
          keyHash: `h-${randomUUID()}`,
          keyPrefix: 'prov_',
          keyType: 'provisioning',
          createdBy: o.owner.id,
        })
        .returning({ id: schema.apiKey.id })
      await db.insert(schema.client).values({ organizationId: o.org.id, name: 'Perron Nord' })
      await deleteOrganization(db, o.owner, o.org.id)
      expect(await getOrganization(db, o.owner.id, { id: o.org.id })).toBeNull()
      expect(await db.$count(schema.client, eq(schema.client.organizationId, o.org.id))).toBe(0)
      // Its keys end with it: nobody is left who could revoke them.
      const [after] = await db.select().from(schema.apiKey).where(eq(schema.apiKey.id, key!.id))
      expect(after!.revokedAt).not.toBeNull()
      await db.delete(schema.apiKey).where(eq(schema.apiKey.id, key!.id))
      expect(
        await db
          .select()
          .from(schema.orgMember)
          .where(eq(schema.orgMember.organizationId, o.org.id)),
      ).toEqual([])
    })
  })

  describe('invitations', () => {
    const verified = (u: Actor) => ({ id: u.id, email: u.email ?? null, emailVerified: true })
    const strict = { requireEmailVerified: true }

    it('grants exactly the invited role, to the invited address only', async () => {
      const o = await org()
      const u = await user('Invitee@Example.com')
      const inv = await createInvitation(db, o.owner, o.org.id, {
        email: ' invitee@example.COM ',
        role: 'editor',
      })
      const out = await acceptInvitation(db, verified(u), inv.token, strict)
      expect(out).toEqual({ organizationId: o.org.id, role: 'editor' })
      expect(await roleOf(o.org.id, u.id)).toBe('editor')
    })

    it('stores only a hash of the token', async () => {
      const o = await org()
      const inv = await createInvitation(db, o.owner, o.org.id, {
        email: 'x@example.com',
        role: 'viewer',
      })
      const [row] = await db
        .select()
        .from(schema.orgInvitation)
        .where(eq(schema.orgInvitation.id, inv.id))
      expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/)
      expect(row!.tokenHash).not.toContain(inv.token)
    })

    it("refuses another person's address, with the same answer as a wrong token", async () => {
      const o = await org()
      const thief = await user('thief@example.com')
      const inv = await createInvitation(db, o.owner, o.org.id, {
        email: 'victim@example.com',
        role: 'editor',
      })
      expect(await code(acceptInvitation(db, verified(thief), inv.token, strict))).toBe(
        'invitation_invalid',
      )
      expect(await code(acceptInvitation(db, verified(thief), 'not-a-token', strict))).toBe(
        'invitation_invalid',
      )
      expect(
        await code(
          acceptInvitation(
            db,
            { id: thief.id, email: null, emailVerified: true },
            inv.token,
            strict,
          ),
        ),
      ).toBe('invitation_invalid')
      expect(await roleOf(o.org.id, thief.id)).toBeUndefined()
    })

    it('needs a verified address when required, and not when the operator turned it off', async () => {
      const o = await org()
      const u = await user('who@example.com')
      const inv = await createInvitation(db, o.owner, o.org.id, {
        email: 'who@example.com',
        role: 'viewer',
      })
      const unverified = { id: u.id, email: 'who@example.com', emailVerified: false }
      expect(await code(acceptInvitation(db, unverified, inv.token, strict))).toBe(
        'email_unverified',
      )
      expect(await roleOf(o.org.id, u.id)).toBeUndefined()
      await acceptInvitation(db, unverified, inv.token, { requireEmailVerified: false })
      expect(await roleOf(o.org.id, u.id)).toBe('viewer')
    })

    it('can be used once, even by two requests at the same time', async () => {
      const o = await org()
      const u = await user('once@example.com')
      const v = await user('once@example.com')
      const inv = await createInvitation(db, o.owner, o.org.id, {
        email: 'once@example.com',
        role: 'viewer',
      })
      const results = await Promise.all([
        code(acceptInvitation(db, verified(u), inv.token, strict)),
        code(acceptInvitation(db, verified(v), inv.token, strict)),
      ])
      expect(results.sort()).toEqual(['invitation_invalid', 'ok'])
    })

    it('refuses an expired, revoked or replaced invitation', async () => {
      const o = await org()
      const u = await user('late@example.com')
      const old = await createInvitation(db, o.owner, o.org.id, {
        email: 'late@example.com',
        role: 'viewer',
      })
      const later = new Date(Date.now() + INVITATION_TTL_MS + 1000)
      expect(await code(acceptInvitation(db, verified(u), old.token, strict, later))).toBe(
        'invitation_invalid',
      )

      const replaced = await createInvitation(db, o.owner, o.org.id, {
        email: 'late@example.com',
        role: 'editor',
      })
      expect(await code(acceptInvitation(db, verified(u), old.token, strict))).toBe(
        'invitation_invalid',
      )
      await revokeInvitation(db, o.owner, o.org.id, replaced.id)
      expect(await code(acceptInvitation(db, verified(u), replaced.token, strict))).toBe(
        'invitation_invalid',
      )
      expect(await roleOf(o.org.id, u.id)).toBeUndefined()
    })

    it('never lowers an existing member, and raises one to the invited role', async () => {
      const o = await org(['editor'])
      const editor = o.members.editor!
      const down = await createInvitation(db, o.owner, o.org.id, {
        email: editor.email!,
        role: 'viewer',
      })
      await acceptInvitation(db, verified(editor), down.token, strict)
      expect(await roleOf(o.org.id, editor.id)).toBe('editor')
      const up = await createInvitation(db, o.owner, o.org.id, {
        email: editor.email!,
        role: 'owner',
      })
      await acceptInvitation(db, verified(editor), up.token, strict)
      expect(await roleOf(o.org.id, editor.id)).toBe('owner')
    })

    it('rejects a malformed address and caps pending invitations', async () => {
      const o = await org()
      for (const email of ['', 'no-at', 'a@b', 'a b@c.d']) {
        expect(await code(createInvitation(db, o.owner, o.org.id, { email, role: 'viewer' }))).toBe(
          'invalid_input',
        )
      }
      const now = new Date()
      await db.insert(schema.orgInvitation).values(
        Array.from({ length: MAX_PENDING_INVITATIONS }, (_, i) => ({
          organizationId: o.org.id,
          email: `bulk${i}@example.com`,
          role: 'viewer',
          tokenHash: `h-${randomUUID()}`,
          expiresAt: new Date(now.getTime() + 3600_000),
        })),
      )
      expect(
        await code(
          createInvitation(db, o.owner, o.org.id, { email: 'extra@example.com', role: 'viewer' }),
        ),
      ).toBe('too_many_invitations')
    })

    it('lists pending invitations without their tokens', async () => {
      const o = await org()
      await createInvitation(db, o.owner, o.org.id, { email: 'p@example.com', role: 'viewer' })
      const list = await listInvitations(db, o.owner, o.org.id)
      expect(list).toHaveLength(1)
      expect(JSON.stringify(list)).not.toMatch(/token/i)
      expect(list[0]).toMatchObject({ email: 'p@example.com', role: 'viewer', expired: false })
    })
  })
})
