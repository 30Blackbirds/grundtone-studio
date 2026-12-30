import { randomUUID } from 'node:crypto'
import { eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mockH3 } from '~~/tests/helpers/endpoint-fixtures'

// Against a real Postgres, like create-brand.pg.test.ts: the lock is what is tested.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) throw new Error('DATABASE_URL is not visible to the tests')

vi.mock('h3', () => mockH3())

describe.skipIf(!DATABASE_URL)('renameBrand', () => {
  let db: typeof import('~~/server/db').db
  let project: typeof import('~~/server/db/schema').project
  let renameBrand: typeof import('./rename-brand').renameBrand
  const teams: string[] = []
  const team = () => {
    teams.push(`rename-brand-${randomUUID()}`)
    return teams.at(-1)!
  }
  const make = async (organizationId: string, name: string) =>
    (await db.insert(project).values({ organizationId, name, slug: randomUUID() }).returning())[0]!
  const stored = async (id: string) =>
    (await db.select().from(project).where(eq(project.id, id)))[0]
  const nameTaken = { statusCode: 409, data: { code: 'name_taken' } }

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    ;({ project } = await import('~~/server/db/schema'))
    ;({ renameBrand } = await import('./rename-brand'))
  })
  afterAll(async () => {
    await db.delete(project).where(inArray(project.organizationId, teams))
  })

  it('changes the name and nothing else', async () => {
    const brand = await make(team(), 'Volbeat')
    await expect(renameBrand(brand, 'Volbeat Shop')).resolves.toEqual({
      id: brand.id,
      slug: brand.slug,
      name: 'Volbeat Shop',
    })
    expect(await stored(brand.id)).toEqual({
      ...brand,
      name: 'Volbeat Shop',
      updatedAt: expect.any(Date),
    })
  })

  it('refuses a name another brand in the team has, but not one of another team', async () => {
    const id = team()
    const brand = await make(id, 'Volbeat')
    await make(id, 'Sort Sol')
    await make(team(), 'Dizzy Mizz Lizzy')
    await expect(renameBrand(brand, ' SORT sol')).rejects.toMatchObject(nameTaken)
    expect((await stored(brand.id))!.name).toBe('Volbeat')
    await expect(renameBrand(brand, 'Dizzy Mizz Lizzy')).resolves.toBeTruthy()
  })

  it('lets a brand change only the case of its own name', async () => {
    const brand = await make(team(), 'volbeat')
    await expect(renameBrand(brand, 'VOLBEAT')).resolves.toMatchObject({ name: 'VOLBEAT' })
  })

  it('answers nothing for a brand that is gone', async () => {
    const gone = { id: randomUUID(), organizationId: team() }
    await expect(renameBrand(gone, 'Volbeat')).resolves.toBeUndefined()
  })

  it('gives a name to one of several who ask at the same time', async () => {
    // Open connections first, or the first call is done before the others begin.
    await Promise.all(Array.from({ length: 4 }, () => db.execute(sql`select pg_sleep(0.05)`)))
    for (let round = 0; round < 5; round += 1) {
      const id = team()
      const brands = await Promise.all(['a', 'b', 'c', 'd'].map((name) => make(id, name)))
      const all = await Promise.allSettled(brands.map((brand) => renameBrand(brand, 'Volbeat')))
      expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    }
  })
})
