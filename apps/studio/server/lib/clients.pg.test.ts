import { randomUUID } from 'node:crypto'
import { eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mockH3 } from '~~/tests/helpers/endpoint-fixtures'

// Against a real Postgres: whose client it is, a name used once and "not while it has
// brands" are what the database holds.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) throw new Error('DATABASE_URL is not visible to the tests')

vi.mock('h3', () => mockH3())
vi.mock('~~/server/lib/audit', async (real) => ({
  ...(await real<typeof import('./audit')>()),
  recordAuditEvent: vi.fn(),
}))

describe.skipIf(!DATABASE_URL)('clients', () => {
  let db: typeof import('~~/server/db').db
  let s: typeof import('~~/server/db/schema')
  let lib: typeof import('./clients')
  let createBrand: typeof import('./create-brand').createBrand
  const teams: string[] = []
  const team = () => {
    teams.push(`clients-${randomUUID()}`)
    return teams.at(-1)!
  }
  const make = async (organizationId: string, name: string, client?: object | null) =>
    createBrand({ organizationId, name, userId: 'maker', client: client as never })
  const clientsOf = (id: string) =>
    db.select().from(s.client).where(eq(s.client.organizationId, id))
  const stored = async (id: string) =>
    (await db.select().from(s.project).where(eq(s.project.id, id)))[0]!
  const code = (statusCode: number, name: string) => ({ statusCode, data: { code: name } })

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    s = await import('~~/server/db/schema')
    lib = await import('./clients')
    ;({ createBrand } = await import('./create-brand'))
  })
  afterAll(async () => {
    await db.delete(s.auditLog).where(inArray(s.auditLog.organizationId, teams))
    await db.delete(s.project).where(inArray(s.project.organizationId, teams))
    await db.delete(s.client).where(inArray(s.client.organizationId, teams))
  })

  it('are made with a brand, and the same name is used again whatever the case', async () => {
    const id = team()
    const first = await make(id, 'Volbeat', { name: 'Perron Nord' })
    expect(first.client).toMatchObject({ name: 'Perron Nord', created: true })
    expect(first.project.clientId).toBe(first.client!.id)
    const second = await make(id, 'Sort Sol', { name: 'PERRON nord' })
    expect(second.client).toEqual({ ...first.client, created: false })
    expect(await clientsOf(id)).toHaveLength(1)
    expect((await make(id, 'Own')).project.clientId).toBeNull()
  })

  it('of another team cannot be used, renamed or deleted', async () => {
    const theirs = (await make(team(), 'Volbeat', { name: 'Perron Nord' })).client!
    const id = team()
    const gone = code(404, 'client_gone')
    await expect(make(id, 'Sort Sol', { id: theirs.id })).rejects.toMatchObject(gone)
    expect(await db.select().from(s.project).where(eq(s.project.organizationId, id))).toEqual([])
    const { project } = await make(id, 'Gasolin')
    await expect(lib.moveBrand(project, { id: theirs.id })).rejects.toMatchObject(gone)
    await expect(lib.renameClient(id, theirs.id, 'Mine')).rejects.toMatchObject(gone)
    await expect(lib.deleteClient(id, theirs.id, {})).rejects.toMatchObject(gone)
    expect((await make(id, 'Ally', { name: 'Perron Nord' })).client!.id).not.toBe(theirs.id)
  })

  it('make no client when the brand is refused', async () => {
    const id = team()
    await make(id, 'Volbeat', undefined)
    await expect(
      make(id, 'Third', { name: 'Perron Nord' }).then(() =>
        createBrand({
          organizationId: id,
          name: 'Fourth',
          slug: 'volbeat',
          userId: 'maker',
          client: { name: 'Havnekompagniet' },
        }),
      ),
    ).rejects.toMatchObject(code(409, 'slug_taken'))
    expect((await clientsOf(id)).map((c) => c.name)).toEqual(['Perron Nord'])
  })

  it('a move changes which client the brand is under and nothing else', async () => {
    const id = team()
    const { project, client } = await make(id, 'Sort Sol Shop', { name: 'Perron Nord' })
    const before = await stored(project.id)
    const moved = await lib.moveBrand(project, { name: 'Havnekompagniet' })
    expect(moved).toMatchObject({
      previous: { id: client!.id, name: 'Perron Nord' },
      client: { name: 'Havnekompagniet', created: true },
    })
    expect(await stored(project.id)).toEqual({
      ...before,
      clientId: moved!.client!.id,
      updatedAt: expect.any(Date),
    })
    expect(await lib.moveBrand(project, null)).toMatchObject({ client: null })
    expect((await stored(project.id)).clientId).toBeNull()
  })

  it('a move of a brand that is gone answers nothing and makes no client', async () => {
    const id = team()
    const gone = { id: randomUUID(), organizationId: id }
    expect(await lib.moveBrand(gone, { name: 'Perron Nord' })).toBeUndefined()
    expect(await clientsOf(id)).toEqual([])
  })

  it('get a new name, but not one the team uses', async () => {
    const id = team()
    const { client } = await make(id, 'Volbeat', { name: 'Perron Nord' })
    await make(id, 'Sort Sol', { name: 'Havnekompagniet' })
    await expect(lib.renameClient(id, client!.id, 'havneKOMPAGNIET')).rejects.toMatchObject(
      code(409, 'client_name_taken'),
    )
    await expect(lib.renameClient(id, client!.id, 'PERRON NORD')).resolves.toEqual({
      id: client!.id,
      name: 'PERRON NORD',
      previous: 'Perron Nord',
    })
  })

  it('are deleted only without brands', async () => {
    const id = team()
    const { project, client } = await make(id, 'Volbeat', { name: 'Perron Nord' })
    await expect(lib.deleteClient(id, client!.id, {})).rejects.toMatchObject(
      code(409, 'client_not_empty'),
    )
    await lib.moveBrand(project, null)
    await expect(lib.deleteClient(id, client!.id, {})).resolves.toMatchObject({
      name: 'Perron Nord',
    })
    expect(await clientsOf(id)).toEqual([])
  })

  it('deleted: the log says who lost access, and who did it', async () => {
    const id = team()
    const { project, client } = await make(id, 'Volbeat', { name: 'Perron Nord' })
    await lib.moveBrand(project, null)
    await db.insert(s.clientMember).values({
      clientId: client!.id,
      userId: 'joan',
      memberEmail: 'joan@example.com',
      role: 'editor',
    })
    await lib.deleteClient(id, client!.id, { actorUserId: 'lita' })
    const log = await db.select().from(s.auditLog).where(eq(s.auditLog.organizationId, id))
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({
      action: 'client.access_changed',
      actorUserId: 'lita',
      targetLabel: 'Perron Nord',
      before: { role: 'editor', memberUserId: 'joan', memberEmail: 'joan@example.com' },
      after: null,
    })
  })

  it('never leave a brand under a client that is deleted at the same time', async () => {
    await Promise.all(Array.from({ length: 4 }, () => db.execute(sql`select pg_sleep(0.05)`)))
    for (let round = 0; round < 10; round += 1) {
      const id = team()
      const { project, client } = await make(id, 'Volbeat', { name: 'Perron Nord' })
      await lib.moveBrand(project, null)
      const [move, removal] = await Promise.allSettled([
        lib.moveBrand(project, { id: client!.id }),
        lib.deleteClient(id, client!.id, {}),
      ])
      expect([move.status, removal.status].toSorted()).toEqual(['fulfilled', 'rejected'])
      const refusal = [move, removal].find((r) => r.status === 'rejected')
      expect((refusal as PromiseRejectedResult).reason.data?.code).toMatch(
        /^client_(gone|not_empty)$/,
      )
    }
  })

  it('make one client when several name it at the same time', async () => {
    const id = team()
    const all = await Promise.all(
      ['Volbeat', 'Sort Sol', 'Gasolin', 'Ally'].map((name) =>
        make(id, name, { name: 'Perron Nord' }),
      ),
    )
    expect(new Set(all.map((b) => b.client!.id)).size).toBe(1)
    expect(all.filter((b) => b.client!.created)).toHaveLength(1)
  })
})
