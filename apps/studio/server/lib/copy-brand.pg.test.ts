import { randomUUID } from 'node:crypto'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockH3 } from '~~/tests/helpers/endpoint-fixtures'
import { finishTheme } from '~~/utils/theme-source'
import type { Tokens } from './tokens'

// Against a real Postgres: what a copy holds, and that nothing of it is left when a
// step fails, is what the database has. Storage and permissions are stand-ins.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) throw new Error('DATABASE_URL is not visible to the tests')

vi.mock('h3', () => mockH3())
const copied: { from: string; to: string }[] = []
const grants: string[] = []
const removed: unknown[] = []
let storage: 'up' | 'down' = 'up'
let permissions: 'up' | 'down' = 'up'
/** What was in the database when the first file was stored. */
let proofAtCopy = -1
vi.mock('~~/server/lib/storage', async (original) => ({
  paths: (await original<typeof import('./storage')>()).paths,
  listObjects: async () => [],
  deleteObject: async () => {},
  copyObject: async (from: string, to: string) => {
    if (proofAtCopy < 0) proofAtCopy = await proofs(to.split('/')[1]!)
    if (storage === 'down' && from.includes('fonts/')) throw new Error(`no ${from}`)
    copied.push({ from, to })
  },
}))
vi.mock('~~/server/lib/authorizer', () => ({
  linkProjectToOrg: async (_e: unknown, id: string) => void grants.push(`team ${id}`),
  grantProjectRole: async (_e: unknown, id: string, user: string, role: string) => {
    if (permissions === 'down') throw new Error('down')
    grants.push(`${user} ${role} ${id}`)
  },
  removeProjectLink: async (_id: string, link: unknown) => void removed.push(link),
}))

const team = `copy-brand-${randomUUID()}`
const user = { id: 'copier', email: 'copier@example.com' }
const fontLicence = { version: 'v1', acceptedAt: '2026-12-30T10:00:00.000Z' }
const LOGO = 'logo-0123456789abcdef.svg'
const ICON = 'favicon-0123456789abcdef.png'
const FONT = 'fonts/asp-400-0123456789abcdef.woff2'
let proofs: (projectId: string) => Promise<number>

const themeOf = (primary: string, own = true) => {
  const { tokens, source } = finishTheme({
    seeds: { primary },
    overrides: { light: { text: '#111111' }, dark: {} },
    ...(own && {
      assets: { logo: { file: LOGO, type: 'svg' }, favicon: { file: ICON, type: 'png' } },
      typography: {
        slots: {
          heading: {
            source: 'custom',
            family: 'Asp',
            files: { 400: FONT },
            fallbacks: ['humanist'],
          },
        },
      },
    }),
  } as Parameters<typeof finishTheme>[0])
  return { tokensJson: tokens as Tokens, themeSource: source }
}

describe.skipIf(!DATABASE_URL)('copyBrand', () => {
  let db: typeof import('~~/server/db').db
  let s: typeof import('~~/server/db/schema')
  let copyBrand: typeof import('./copy-brand').copyBrand

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    s = await import('~~/server/db/schema')
    ;({ copyBrand } = await import('./copy-brand'))
    proofs = (id) => db.$count(s.fontLicenceAttestation, eq(s.fontLicenceAttestation.projectId, id))
  })
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const list of [copied, grants, removed]) list.length = 0
    storage = permissions = 'up'
    proofAtCopy = -1
  })
  afterAll(async () => {
    const ids = (await brands()).map((b) => b.id)
    if (ids.length) {
      await db.delete(s.activeVersion).where(inArray(s.activeVersion.projectId, ids))
      await db.delete(s.project).where(inArray(s.project.id, ids))
    }
    await db.delete(s.client).where(eq(s.client.organizationId, team))
    const old = await db
      .delete(s.fontLicenceAttestation)
      .where(eq(s.fontLicenceAttestation.organizationId, team))
      .returning({ id: s.fontLicenceAttestation.projectId })
    const cleaned = old.map((o) => o.id)
    if (cleaned.length) {
      await db.delete(s.brandCleanup).where(inArray(s.brandCleanup.projectId, cleaned))
    }
  })

  const brands = () => db.select().from(s.project).where(eq(s.project.organizationId, team))
  const versions = (id: string) =>
    db
      .select()
      .from(s.configVersion)
      .where(eq(s.configVersion.projectId, id))
      .orderBy(s.configVersion.version)

  /** A brand with a key, a guest, a live version 3 and maybe a draft. */
  async function brand(live: object | null, draft: object | null = null) {
    const name = `Sort Sol ${randomUUID()}`
    const [project] = await db
      .insert(s.project)
      .values({ organizationId: team, slug: randomUUID(), name })
      .returning()
    const projectId = project!.id
    if (live) {
      const [version] = await db
        .insert(s.configVersion)
        .values({ projectId, version: 3, status: 'published', ...live } as never)
        .returning()
      await db
        .insert(s.activeVersion)
        .values({ projectId, configVersionId: version!.id, activatedBy: 'maker' })
    }
    if (draft) {
      await db
        .insert(s.configVersion)
        .values({ projectId, version: 4, status: 'draft', ...draft } as never)
    }
    await db.insert(s.apiKey).values({
      projectId,
      keyHash: randomUUID(),
      keyPrefix: 'pk_live_1',
      createdBy: 'maker',
    })
    await db.insert(s.projectMember).values({ projectId, userId: 'visitor', role: 'viewer' })
    return project!
  }
  const copy = (from: Parameters<typeof copyBrand>[1]['from'], more: object = {}) =>
    copyBrand({} as never, { from, name: `Outlet ${randomUUID()}`, user, fontLicence, ...more })

  it('copies what is live, as a draft with its own files and nothing else', async () => {
    const live = themeOf('#0059b3')
    const from = await brand(live)
    const before = await versions(from.id)
    const made = await copy(from, { name: 'Sort Sol Outlet' })
    expect(made).toMatchObject({ name: 'Sort Sol Outlet', slug: 'sort-sol-outlet' })

    const rows = await versions(made.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'draft', publishedAt: null, publishedBy: 'copier' })
    expect(rows[0]!.tokensJson).toEqual(live.tokensJson)
    expect(rows[0]!.themeSource).toEqual(live.themeSource)
    expect(copied).toHaveLength(3)
    for (const file of [LOGO, ICON, FONT]) {
      expect(copied).toContainEqual({
        from: `p/${from.id}/v3/${file}`,
        to: `p/${made.id}/draft/${file}`,
      })
    }
    expect(await db.$count(s.apiKey, eq(s.apiKey.projectId, made.id))).toBe(0)
    expect(await db.$count(s.projectMember, eq(s.projectMember.projectId, made.id))).toBe(0)
    expect(await db.$count(s.activeVersion, eq(s.activeVersion.projectId, made.id))).toBe(0)
    expect(grants).toEqual([`team ${made.id}`, `copier admin ${made.id}`])
    expect(await versions(from.id)).toEqual(before)
  })

  it('takes the draft when there is one, with the files of the draft', async () => {
    const from = await brand(themeOf('#0059b3', false), themeOf('#9a1b1b'))
    const made = await copy(from)
    expect((await versions(made.id))[0]!.themeSource?.seeds).toEqual({ primary: '#9a1b1b' })
    expect(copied.map((c) => c.from)).toContain(`p/${from.id}/draft/${LOGO}`)
  })

  it('puts the copy under the same client', async () => {
    const from = await brand(null)
    const [client] = await db
      .insert(s.client)
      .values({ organizationId: team, name: 'Perron Nord' })
      .returning()
    const made = await copy({ ...from, clientId: client!.id })
    expect((await brands()).find((b) => b.id === made.id)!.clientId).toBe(client!.id)
  })

  it('copies a brand nobody has worked on as one', async () => {
    const made = await copy(await brand(null), { fontLicence: undefined })
    expect(await versions(made.id)).toEqual([])
    expect(copied).toEqual([])
  })

  it('needs the licence for own fonts, and stores it before the files', async () => {
    const from = await brand(themeOf('#0059b3'))
    const count = (await brands()).length
    await expect(copy(from, { fontLicence: undefined })).rejects.toMatchObject({
      statusCode: 400,
      data: { code: 'licence_attestation_required' },
    })
    expect(await brands()).toHaveLength(count)

    const made = await copy(from)
    expect(proofAtCopy).toBe(1)
    const rows = await db
      .select()
      .from(s.fontLicenceAttestation)
      .where(eq(s.fontLicenceAttestation.projectId, made.id))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      organizationId: team,
      slot: 'heading',
      family: 'Asp',
      weight: 400,
      file: FONT,
      version: 'v1',
      acceptedAt: new Date(fontLicence.acceptedAt),
      userId: 'copier',
      userEmail: 'copier@example.com',
      servingEndedAt: null,
    })
  })

  it('asks for no licence, and stores none, for a font from the list', async () => {
    const theme = themeOf('#0059b3', false)
    theme.tokensJson.typography = {
      slots: {
        body: { source: 'curated', family: 'Manrope', weights: [400], fallbacks: ['humanist'] },
      },
    }
    const made = await copy(await brand(theme), { fontLicence: undefined })
    expect(await proofs(made.id)).toBe(0)
    expect((await versions(made.id))[0]!.tokensJson).toEqual(theme.tokensJson)
  })

  it.each([
    ['a file cannot be copied', () => (storage = 'down'), 'copy_failed'],
    ['its maker cannot get access', () => (permissions = 'down'), undefined],
  ])('leaves no half brand when %s', async (_what, fail, code) => {
    const from = await brand(themeOf('#0059b3'))
    const count = (await brands()).length
    fail()
    const error = await copy(from).catch((e: unknown) => e)
    expect(error).toMatchObject({ statusCode: 502 })
    expect((error as { data?: { code: string } }).data?.code).toBe(code)
    expect(await brands()).toHaveLength(count)
    await vi.waitFor(() => expect(removed).toContainEqual({ kind: 'org', id: team }))
    expect(removed).toContainEqual({ kind: 'user', id: 'copier', role: 'admin' })
    // The reason in the log names no file.
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('fonts/')
  })
})
