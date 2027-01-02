import { randomUUID } from 'node:crypto'
import { and, eq, inArray } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

// Owner transfer and the caller's own roles (AUTH_MODE=oidc), against a REAL
// Postgres. Denials first: only an owner transfers, never to an outsider, a
// disabled user or themself, and the organisation is never without an owner.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}

const send = vi.fn()
vi.mock('./email', () => ({
  email: { send: (m: unknown) => send(m) },
  mailErrorCode: () => 'EFAIL',
}))

type Db = typeof import('~~/server/db').db
let db: Db
let schema: typeof import('~~/server/db/schema')
let orgs: typeof import('./local-orgs')
let ops: typeof import('./org-membership')

const userIds: string[] = []
const orgIds: string[] = []
type U = { id: string; email: string }
const ev = (u: U | null): H3Event =>
  ({
    context: u ? { auth: { sub: u.id, tenant: null, email: u.email } } : {},
    node: { req: { headers: {}, socket: {} } },
  }) as unknown as H3Event

async function status(p: Promise<unknown>): Promise<number | 'ok'> {
  return p.then(
    () => 'ok' as const,
    (e: { statusCode?: number }) => e.statusCode ?? 500,
  )
}

describe.skipIf(!DATABASE_URL)('ownership transfer (real Postgres)', () => {
  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    orgs = await import('./local-orgs')
    ops = await import('./org-membership')
  })
  beforeEach(() => {
    vi.stubEnv('AUTH_MODE', 'oidc')
    vi.stubEnv('AUTHORIZER', 'local')
  })
  afterEach(() => vi.unstubAllEnvs())
  afterAll(async () => {
    if (!db) return
    if (orgIds.length) {
      await db.delete(schema.auditLog).where(inArray(schema.auditLog.organizationId, orgIds))
      await db.delete(schema.orgMember).where(inArray(schema.orgMember.organizationId, orgIds))
      await db.delete(schema.organization).where(inArray(schema.organization.id, orgIds))
    }
    if (userIds.length) await db.delete(schema.appUser).where(inArray(schema.appUser.id, userIds))
    await db.$client.end()
  })

  async function user(over: Partial<typeof schema.appUser.$inferInsert> = {}): Promise<U> {
    const id = randomUUID()
    const email = `u-${id.slice(0, 8)}@example.com`
    userIds.push(id)
    await db.insert(schema.appUser).values({ id, email, emailVerified: true, ...over })
    return { id, email }
  }
  async function setup() {
    const owner = await user()
    const o = await orgs.createOrganization(db, owner, {
      name: 'Acme',
      slug: `acme-${randomUUID().slice(0, 8)}`,
    })
    orgIds.push(o.id)
    const add = async (role: string, over: Partial<typeof schema.appUser.$inferInsert> = {}) => {
      const u = await user(over)
      await db.insert(schema.orgMember).values({ organizationId: o.id, userId: u.id, role })
      return u
    }
    return { owner, orgId: o.id, add }
  }
  const roles = async (orgId: string) =>
    Object.fromEntries(
      (
        await db.select().from(schema.orgMember).where(eq(schema.orgMember.organizationId, orgId))
      ).map((m) => [m.userId, m.role]),
    )
  const transfer = (u: U | null, orgId: string, to: string, stepDownTo?: 'viewer' | 'editor') =>
    ops.transferOwnership({ db } as never, ev(u), orgId, to, stepDownTo)

  describe('denials', () => {
    it('an editor, a viewer and an outsider cannot transfer; nothing changes', async () => {
      const { owner, orgId, add } = await setup()
      const editor = await add('editor')
      const viewer = await add('viewer')
      const outsider = await user()
      const before = await roles(orgId)
      expect(await status(transfer(editor, orgId, viewer.id))).toBe(403)
      expect(await status(transfer(viewer, orgId, editor.id))).toBe(403)
      expect(await status(transfer(outsider, orgId, owner.id))).toBe(404)
      expect(await status(transfer(null, orgId, owner.id))).toBe(401)
      expect(await roles(orgId)).toEqual(before)
    })

    it('not to a non-member, a disabled member, or oneself', async () => {
      const { owner, orgId, add } = await setup()
      const stranger = await user()
      const disabled = await add('viewer', { disabledAt: new Date() })
      const before = await roles(orgId)
      expect(await status(transfer(owner, orgId, stranger.id))).toBe(404)
      expect(await status(transfer(owner, orgId, disabled.id))).toBe(400)
      expect(await status(transfer(owner, orgId, owner.id))).toBe(400)
      expect(await roles(orgId)).toEqual(before)
    })

    it('a member of ANOTHER organisation cannot be reached through this one', async () => {
      const a = await setup()
      const b = await setup()
      const bMember = await b.add('viewer')
      expect(await status(transfer(a.owner, a.orgId, bMember.id))).toBe(404)
      expect((await roles(b.orgId))[bMember.id]).toBe('viewer')
    })
  })

  it('hands ownership over in one step; the old owner becomes editor by default', async () => {
    const { owner, orgId, add } = await setup()
    const m = await add('viewer')
    expect(await transfer(owner, orgId, m.id)).toEqual({ ok: true, emailSent: true })
    expect(await roles(orgId)).toEqual({ [owner.id]: 'editor', [m.id]: 'owner' })
    const auditRows = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.organizationId, orgId),
          eq(schema.auditLog.action, 'member.role_changed'),
        ),
      )
    expect(auditRows).toHaveLength(2)
    // The previous owner no longer can.
    expect(await status(transfer(owner, orgId, m.id))).toBe(403)
  })

  it('writes to the new owner only, and the team is handed over also when the mail fails', async () => {
    const { owner, orgId, add } = await setup()
    const m = await add('editor')
    const [org] = await db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId))
    send.mockClear()
    expect(await status(transfer(m, orgId, owner.id))).toBe(403)
    expect(send).not.toHaveBeenCalled()

    await transfer(owner, orgId, m.id)
    expect(send).toHaveBeenCalledTimes(1)
    const mail = send.mock.calls[0]![0] as { to: string; subject: string; text: string }
    expect(mail.to).toBe(m.email)
    expect(mail.subject).toContain('Acme')
    expect(mail.text).toContain(`/orgs/${org!.slug}`)

    send.mockRejectedValueOnce(new Error('down'))
    expect(await transfer(m, orgId, owner.id)).toEqual({ ok: true, emailSent: false })
    expect((await roles(orgId))[owner.id]).toBe('owner')
  })

  it('an existing co-owner keeps owner; the caller may step down to viewer', async () => {
    const { owner, orgId, add } = await setup()
    const co = await add('owner')
    await transfer(owner, orgId, co.id, 'viewer')
    expect(await roles(orgId)).toEqual({ [owner.id]: 'viewer', [co.id]: 'owner' })
  })

  it('two owners transferring to each other at once never leave the org without an owner', async () => {
    const { owner, orgId, add } = await setup()
    const co = await add('owner')
    await Promise.allSettled([transfer(owner, orgId, co.id), transfer(co, orgId, owner.id)])
    expect(Object.values(await roles(orgId))).toContain('owner')
  })
})
