import { randomUUID } from 'node:crypto'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectLink } from './project-link'

// Against a real Postgres: "all of it or nothing" and what goes with the brand are
// what the database does. Storage, CDN and permissions service are stand-ins.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) throw new Error('DATABASE_URL is not visible to the tests')

const files = new Set<string>()
const down = { files: false, cdn: false, access: false }
const purged: string[][] = []
const removed: ProjectLink[] = []
const forgotten: unknown[][] = []
const counted: string[] = []
vi.mock('~~/server/lib/storage', async (original) => ({
  paths: (await original<typeof import('./storage')>()).paths,
  listObjects: async (prefix: string) => {
    if (down.files) throw new Error('storage is down')
    return [...files].filter((f) => f.startsWith(prefix))
  },
  deleteObject: async (key: string) => void files.delete(key),
}))
vi.mock('~~/server/lib/bunny', () => ({
  purgeKeys: async (prefixes: string[]) => {
    purged.push(prefixes)
    return !down.cdn
  },
}))
vi.mock('~~/server/lib/authorizer', () => ({
  removeProjectLink: async (_id: string, link: ProjectLink) => {
    if (down.access && link.kind === 'machine') throw new Error('no answer')
    removed.push(link)
  },
}))
vi.mock('~~/server/lib/served', () => ({ forgetBrand: (...a: unknown[]) => forgotten.push(a) }))
vi.mock('~~/server/lib/brand-hooks', () => ({
  notifyBrandCountChanged: (id: string) => counted.push(id),
}))

const organizationId = `delete-brand-${randomUUID()}`
// Other files look for theirs in the same database.
const guest = `guest-${randomUUID()}`
const LATER = 11 * 60 * 1000

describe.skipIf(!DATABASE_URL)('deleteBrand', () => {
  let db: typeof import('~~/server/db').db
  let s: typeof import('~~/server/db/schema')
  let deleteBrand: typeof import('./delete-brand').deleteBrand
  let clean: typeof import('./clean-up-brand')

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    s = await import('~~/server/db/schema')
    ;({ deleteBrand } = await import('./delete-brand'))
    clean = await import('./clean-up-brand')
  })
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    Object.assign(down, { files: false, cdn: false, access: false })
    for (const list of [purged, removed, forgotten, counted]) list.length = 0
    files.clear()
  })
  const made: string[] = []
  afterAll(async () => {
    if (!made.length) return
    await db.delete(s.activeVersion).where(inArray(s.activeVersion.projectId, made))
    await db.delete(s.project).where(inArray(s.project.id, made))
    await db.delete(s.brandCleanup).where(inArray(s.brandCleanup.projectId, made))
    await db.delete(s.auditLog).where(eq(s.auditLog.organizationId, organizationId))
    await db
      .delete(s.fontLicenceAttestation)
      .where(eq(s.fontLicenceAttestation.organizationId, organizationId))
  })

  /** A brand with one of everything. */
  async function brand() {
    const [project] = await db
      .insert(s.project)
      .values({ organizationId, slug: randomUUID(), name: 'Sort Sol Shop' })
      .returning()
    const projectId = project!.id
    made.push(projectId)
    const key = (start: string, more: object = {}) => ({
      projectId,
      keyHash: randomUUID(),
      keyPrefix: start,
      createdBy: 'maker',
      ...more,
    })
    const [app, server, stopped] = await db
      .insert(s.apiKey)
      .values([
        key('pk_live_1'),
        key('sk_live_2', { keyType: 'secret' }),
        key('pk_live_3', { revokedAt: new Date() }),
      ])
      .returning()
    await db
      .insert(s.projectMachineGrant)
      .values({ projectId, apiKeyId: server!.id, role: 'editor' })
    const [live] = await db
      .insert(s.configVersion)
      .values([
        { projectId, version: 1, tokensJson: {}, status: 'published' },
        { projectId, version: 2, tokensJson: {}, status: 'draft' },
      ])
      .returning()
    await db
      .insert(s.activeVersion)
      .values({ projectId, configVersionId: live!.id, activatedBy: 'maker' })
    await db.insert(s.projectMember).values({ projectId, userId: guest, role: 'viewer' })
    await db.insert(s.projectInvitation).values({
      projectId,
      email: 'jacob@example.com',
      role: 'viewer',
      invitedBy: 'maker',
      expiresAt: new Date(),
    })
    await db.insert(s.auditLog).values({
      organizationId,
      action: 'project.created',
      targetId: projectId,
      actorUserId: 'maker',
    })
    const ended = new Date('2026-01-01')
    await db.insert(s.fontLicenceAttestation).values(
      [null, ended].map((servingEndedAt, i) => ({
        projectId,
        organizationId,
        slot: 'body',
        file: `fonts/${i}.woff2`,
        weight: 400,
        family: 'Asp',
        version: '1',
        acceptedAt: ended,
        userId: 'maker',
        servingEndedAt,
      })),
    )
    files.add(`p/${projectId}/current.css`)
    files.add(`p/${projectId}/v1/tokens.css`)
    files.add(`p/${projectId}/draft/logo.svg`)
    return {
      id: projectId,
      organizationId,
      hashes: [app!, server!, stopped!].map((k) => k.keyHash),
    }
  }
  const rowsOf = async (id: string) => {
    const count = (table: typeof s.apiKey | typeof s.configVersion | typeof s.projectMember) =>
      db.$count(table, eq(table.projectId, id))
    return {
      project: await db.$count(s.project, eq(s.project.id, id)),
      keys: await count(s.apiKey),
      versions: await count(s.configVersion),
      members: await count(s.projectMember),
      live: await db.$count(s.activeVersion, eq(s.activeVersion.projectId, id)),
      invitations: await db.$count(s.projectInvitation, eq(s.projectInvitation.projectId, id)),
      grants: await db.$count(s.projectMachineGrant, eq(s.projectMachineGrant.projectId, id)),
    }
  }
  const left = async (id: string) =>
    (await db.select().from(s.brandCleanup).where(eq(s.brandCleanup.projectId, id)))[0]
  const at = (ms: number) => new Date(Date.now() + ms)

  it('takes everything with it, and leaves other brands alone', async () => {
    const [mine, other] = [await brand(), await brand()]
    await expect(deleteBrand(mine)).resolves.toEqual({ keys: 2, versions: 1 })

    expect(Object.values(await rowsOf(mine.id))).toEqual(Array(7).fill(0))
    expect(await rowsOf(other.id)).toMatchObject({ project: 1, keys: 3, versions: 2, live: 1 })
    expect(forgotten).toEqual([[mine.id, expect.arrayContaining(mine.hashes)]])
    expect(counted).toEqual([organizationId])

    await vi.waitFor(() => expect(removed).toHaveLength(5))
    expect([...files].filter((f) => f.includes(mine.id))).toEqual([])
    expect([...files].filter((f) => f.includes(other.id))).toHaveLength(3)
    expect(purged).toEqual([['pk_live_1', 'sk_live_2']])
    expect(removed).toEqual(
      expect.arrayContaining([
        { kind: 'user', id: guest, role: 'viewer' },
        // Brands from before the three roles made their maker an admin.
        { kind: 'user', id: 'maker', role: 'admin' },
        { kind: 'user', id: 'maker', role: 'editor' },
        { kind: 'machine', id: expect.any(String), role: 'editor' },
        { kind: 'org', id: organizationId },
      ]),
    )
  })

  it('finds the maker of a copy too', async () => {
    const { id } = await brand()
    await db.update(s.auditLog).set({ action: 'project.copied' }).where(eq(s.auditLog.targetId, id))
    await deleteBrand({ id, organizationId })
    await vi.waitFor(() =>
      expect(removed).toContainEqual({ kind: 'user', id: 'maker', role: 'admin' }),
    )
  })

  it('keeps the font confirmations, and starts the time of those still in use', async () => {
    const { id } = await brand()
    await deleteBrand({ id, organizationId })
    const kept = await db
      .select()
      .from(s.fontLicenceAttestation)
      .where(eq(s.fontLicenceAttestation.projectId, id))
      .orderBy(s.fontLicenceAttestation.file)
    expect(kept).toHaveLength(2)
    expect(kept[0]!.servingEndedAt!.getTime()).toBeGreaterThan(Date.now() - 60_000)
    expect(kept[1]!.servingEndedAt).toEqual(new Date('2026-01-01'))
  })

  it('deletes nothing when it cannot be told what is left to remove', async () => {
    const { id } = await brand()
    // The row is there already, so storing it fails, in the same transaction.
    await db.insert(s.brandCleanup).values({ projectId: id, keyPrefixes: [], links: [] })
    await expect(deleteBrand({ id, organizationId })).rejects.toThrow()
    expect(await rowsOf(id)).toMatchObject({ project: 1, keys: 3, versions: 2, live: 1 })
    expect(forgotten).toEqual([])
  })

  it('is done by one of two who ask at the same time', async () => {
    const { id } = await brand()
    const both = await Promise.all([1, 2].map(() => deleteBrand({ id, organizationId })))
    expect(both.filter(Boolean)).toHaveLength(1)
  })

  it('takes a key with it that is made at the same moment', async () => {
    const { id } = await brand()
    let deleting: ReturnType<typeof deleteBrand>
    await db.transaction(async (tx) => {
      await tx.insert(s.apiKey).values({
        projectId: id,
        keyHash: 'just-made-' + id,
        keyPrefix: 'pk_live_4',
        createdBy: 'maker',
      })
      deleting = deleteBrand({ id, organizationId })
      await new Promise((r) => setTimeout(r, 200))
    })
    await expect(deleting!).resolves.toMatchObject({ keys: 3 })
    expect(forgotten[0]![1]).toContain('just-made-' + id)
  })

  it.each(['files', 'cdn', 'access'] as const)('is not done while only %s fails', async (what) => {
    const { id } = await brand()
    down[what] = true
    await deleteBrand({ id, organizationId })
    await expect(clean.cleanUpBrand(id, at(LATER))).resolves.toBe(false)
    expect(await left(id)).toBeDefined()
  })

  it('tries again until all of it is gone, and never what is done', async () => {
    const { id } = await brand()
    Object.assign(down, { files: true, cdn: true, access: true })
    await deleteBrand({ id, organizationId })
    await vi.waitFor(async () => expect((await left(id))!.links).toHaveLength(1))
    expect([...files].some((f) => f.includes(id))).toBe(true)

    // A day later and still down: it is not forgotten.
    await expect(clean.cleanUpBrand(id, at(24 * 60 * 60 * 1000))).resolves.toBe(false)
    expect(await left(id)).toBeDefined()

    Object.assign(down, { files: false, cdn: false, access: false })
    removed.length = 0
    await expect(clean.cleanUpBrand(id, at(LATER))).resolves.toBe(true)
    expect([...files].some((f) => f.includes(id))).toBe(false)
    expect(removed).toEqual([{ kind: 'machine', id: expect.any(String), role: 'editor' }])
    expect(await left(id)).toBeUndefined()
  })

  it('removes a file that a publish on its way stored afterwards', async () => {
    const { id } = await brand()
    await deleteBrand({ id, organizationId })
    await vi.waitFor(() => expect(files.size).toBe(0))
    files.add(`p/${id}/v2/tokens.css`)
    await clean.cleanUpBrands(at(LATER))
    expect(files.size).toBe(0)
    expect(await left(id)).toBeUndefined()
  })
})
