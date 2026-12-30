import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Against a REAL Postgres: what "the same theme" is, is decided by the database.
// Not measured: that the storage removes the file it is asked to.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}
vi.mock('~~/server/lib/audit', () => ({ recordAuditEvent: () => Promise.resolve() }))
const removed: string[] = []
const restored: number[] = []
let storageFails = false
vi.mock('~~/server/lib/storage', () => ({
  paths: () => ({ draftAsset: (name: string) => `draft/${name}` }),
  deleteObject: (key: string) => {
    if (storageFails) return Promise.reject(new Error('down'))
    removed.push(key)
    return Promise.resolve()
  },
}))
vi.mock('~~/server/lib/live-files', () => ({
  restoreOldNames: (_id: string, version: number) => {
    restored.push(version)
    return Promise.resolve()
  },
}))

const organizationId = `dd-${randomUUID()}`
const OLD = { colors: { primary: '#0059b3', text: '#111111' } }
const NEW = { colors: { primary: '#aa0033', text: '#111111' } }
const logo = (mark: string) => ({
  assets: { logo: { file: `logo-${mark.repeat(16)}.svg`, type: 'svg' } },
})

describe.skipIf(!DATABASE_URL)('the draft goes away (real Postgres)', () => {
  let db: typeof import('~~/server/db').db
  let schema: typeof import('~~/server/db/schema')
  let deleteDraft: typeof import('./delete-draft').deleteDraft
  let saveDraft: typeof import('./save-draft').saveDraft

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    ;({ deleteDraft } = await import('./delete-draft'))
    ;({ saveDraft } = await import('./save-draft'))
  })
  beforeEach(() => {
    removed.length = 0
    restored.length = 0
    storageFails = false
  })
  afterAll(async () => {
    const ours = await db
      .select({ id: schema.project.id })
      .from(schema.project)
      .where(eq(schema.project.organizationId, organizationId))
    for (const { id } of ours) {
      await db.delete(schema.activeVersion).where(eq(schema.activeVersion.projectId, id))
      await db.delete(schema.project).where(eq(schema.project.id, id))
    }
  })

  async function brand(live?: object, themeSource: unknown = null) {
    const slug = randomUUID()
    const [project] = await db
      .insert(schema.project)
      .values({ organizationId, slug, name: slug })
      .returning()
    const id = project!.id
    if (live) {
      const [version] = await db
        .insert(schema.configVersion)
        .values({
          projectId: id,
          version: 1,
          status: 'published',
          tokensJson: live as never,
          themeSource: themeSource as never,
        })
        .returning()
      await db
        .insert(schema.activeVersion)
        .values({ projectId: id, configVersionId: version!.id, activatedBy: 'u' })
    }
    return id
  }
  const save = (id: string, theme: object) =>
    saveDraft(
      null as never,
      { organization: { id: organizationId }, project: { name: 'Volbeat' }, userId: 'u' },
      id,
      theme as never,
    )
  const rows = (id: string) =>
    db
      .select({
        version: schema.configVersion.version,
        status: schema.configVersion.status,
        tokensJson: schema.configVersion.tokensJson,
      })
      .from(schema.configVersion)
      .where(eq(schema.configVersion.projectId, id))
      .orderBy(schema.configVersion.version)

  describe('deleteDraft', () => {
    it('removes the draft, and leaves what is live', async () => {
      const id = await brand(OLD)
      const other = await brand(OLD)
      await save(id, NEW)
      await save(other, NEW)
      expect(await deleteDraft(id)).toEqual({ version: 2 })
      expect(await rows(id)).toEqual([{ version: 1, status: 'published', tokensJson: OLD }])
      expect(await rows(other)).toHaveLength(2)
    })

    it('says when there is no draft, and does no harm', async () => {
      const id = await brand(OLD)
      expect(await deleteDraft(id)).toBe('no_draft')
      expect(await rows(id)).toHaveLength(1)
      expect(await deleteDraft(await brand())).toBe('no_draft')
    })

    it('keeps the draft of a brand that was never published', async () => {
      const id = await brand()
      await save(id, NEW)
      expect(await deleteDraft(id)).toBe('never_published')
      expect(await rows(id)).toHaveLength(1)
    })

    it('removes the files only the draft used', async () => {
      const id = await brand({ ...OLD, ...logo('a') })
      await save(id, { ...NEW, ...logo('b') })
      await deleteDraft(id)
      expect(removed).toEqual(['draft/logo-bbbbbbbbbbbbbbbb.svg'])
      expect(restored).toEqual([1])
    })

    it('keeps a file that a version uses', async () => {
      const id = await brand({ ...OLD, ...logo('a') })
      await save(id, { ...NEW, ...logo('a') })
      await deleteDraft(id)
      expect(removed).toEqual([])
    })

    it('is done even when the storage does not answer', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      storageFails = true
      const id = await brand(OLD)
      await save(id, { ...NEW, ...logo('b') })
      expect(await deleteDraft(id)).toEqual({ version: 2 })
      expect(warn).toHaveBeenCalledOnce()
      warn.mockRestore()
    })
  })

  describe('saving what is live', () => {
    it('leaves no draft, whatever the order of the fields', async () => {
      const id = await brand(OLD)
      expect(await save(id, NEW)).toMatchObject({ sameAsLive: false })
      const back = { colors: Object.fromEntries(Object.entries(OLD.colors).reverse()) }
      expect(await save(id, back)).toMatchObject({ sameAsLive: true })
      expect(await rows(id)).toHaveLength(1)
    })

    it('keeps the draft when the colours are made from brand colours now', async () => {
      const seeds = { seeds: { primary: '#0059b3' }, overrides: { light: {}, dark: {} } }
      const id = await brand()
      const made = await save(id, seeds)
      const same = await brand(made.tokensJson as object)
      expect(await save(same, seeds)).toMatchObject({ sameAsLive: false })
      const known = await brand(made.tokensJson as object, made.themeSource)
      expect(await save(known, seeds)).toMatchObject({ sameAsLive: true })
    })

    it('keeps the first draft of a brand that was never published', async () => {
      const id = await brand()
      expect(await save(id, OLD)).toMatchObject({ sameAsLive: false })
      expect(await rows(id)).toHaveLength(1)
    })
  })
})
