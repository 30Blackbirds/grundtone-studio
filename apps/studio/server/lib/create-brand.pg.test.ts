import { randomUUID } from 'node:crypto'
import { eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mockH3 } from '~~/tests/helpers/endpoint-fixtures'
import { generate } from '@grundtone-studio/palette'
import { finishTheme } from '~~/utils/theme-source'

// Against a real Postgres: "both or neither" and "not two at the same time" are
// what the database does, and a mocked one cannot show it. In CI a missing
// DATABASE_URL is a failure, never a silent skip (see brand-quota.race.test.ts).
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) throw new Error('DATABASE_URL is not visible to the tests')

vi.mock('h3', () => mockH3())
vi.mock('~~/server/lib/audit', () => ({ recordAuditEvent: vi.fn() }))

describe.skipIf(!DATABASE_URL)('createBrand', () => {
  let db: typeof import('~~/server/db').db
  let schema: typeof import('~~/server/db/schema')
  let createBrand: typeof import('./create-brand').createBrand
  const teams: string[] = []
  const team = () => {
    const id = `create-brand-${randomUUID()}`
    teams.push(id)
    return id
  }
  const make = (organizationId: string, name: string, more: object = {}) =>
    createBrand({ organizationId, name, userId: 'maker', ...more })
  const brandsOf = (organizationId: string) =>
    db.select().from(schema.project).where(eq(schema.project.organizationId, organizationId))

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    ;({ createBrand } = await import('./create-brand'))
  })
  afterAll(async () => {
    await db.delete(schema.project).where(inArray(schema.project.organizationId, teams))
  })

  it('stores the brand with a whole theme as its first draft', async () => {
    const { project, draft } = await make(team(), 'Sort Sol Shop', {
      theme: finishTheme({
        seeds: { primary: '#0059b3' },
        overrides: { light: {}, dark: {} },
      }),
    })
    expect(project.slug).toBe('sort-sol-shop')
    const rows = await db
      .select()
      .from(schema.configVersion)
      .where(eq(schema.configVersion.projectId, project.id))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'draft', version: draft?.version, publishedAt: null })
    expect(rows[0]!.themeSource?.seeds).toEqual({ primary: '#0059b3' })
    expect(rows[0]!.tokensJson).toMatchObject({
      colors: generate({ primary: '#0059b3' }, 'light'),
      dark: { colors: generate({ primary: '#0059b3' }, 'dark') },
    })
  })

  it('stores neither when the draft cannot be stored', async () => {
    const id = team()
    await expect(make(id, 'Broken', { theme: { tokens: null, source: null } })).rejects.toThrow()
    expect(await brandsOf(id)).toEqual([])
  })

  it('makes no draft without a theme', async () => {
    expect((await make(team(), 'Bare', { slug: 'mine' })).draft).toBeNull()
  })

  it('refuses a name the team has, whatever the case, but not one of another team', async () => {
    const id = team()
    await make(id, 'Sort Sol Shop')
    await expect(make(id, ' sort sol SHOP')).rejects.toMatchObject({
      statusCode: 409,
      data: { code: 'name_taken' },
    })
    await expect(make(team(), 'Sort Sol Shop')).resolves.toBeTruthy()
  })

  it('counts up when the address is taken, but refuses one that was asked for', async () => {
    const id = team()
    await make(id, 'Sort Sol')
    expect((await make(id, 'Sort-Sol')).project.slug).toBe('sort-sol-2')
    expect((await make(id, '東京')).project.slug).toBe('brand')
    await expect(make(id, 'Third', { slug: 'sort-sol' })).rejects.toMatchObject({
      statusCode: 409,
      data: { code: 'slug_taken' },
    })
  })

  it('gives a name to one of several who ask at the same time', async () => {
    // The pool connects when it is needed. Without open connections the first call
    // is done before the others begin, and a missing lock is never seen.
    await Promise.all(Array.from({ length: 4 }, () => db.execute(sql`select pg_sleep(0.05)`)))
    for (let round = 0; round < 5; round += 1) {
      const id = team()
      // An address each: a taken address would refuse them too.
      const all = await Promise.allSettled(
        ['Volbeat', 'VOLBEAT', 'volbeat', 'Volbeat'].map((name, i) =>
          make(id, name, { slug: `v-${i}` }),
        ),
      )
      const refused = all.filter((r) => r.status === 'rejected').map((r) => r.reason.data?.code)
      expect(refused).toEqual(['name_taken', 'name_taken', 'name_taken'])
      expect(await brandsOf(id)).toHaveLength(1)
    }
  })
})
