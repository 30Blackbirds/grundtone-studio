import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// Publishing and saving at the same time, against a REAL Postgres: the row lock
// and the order Postgres gives the fields cannot be seen with a stand-in.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}
vi.mock('~~/server/lib/audit', () => ({ recordAuditEvent: () => Promise.resolve() }))

const organizationId = `pd-${randomUUID()}`
const RED = { colors: { primary: '#aa0033', text: '#111111' } }
const BLUE = { colors: { primary: '#0059b3', text: '#111111' } }

describe.skipIf(!DATABASE_URL)('promoteDraft (real Postgres)', () => {
  let db: typeof import('~~/server/db').db
  let schema: typeof import('~~/server/db/schema')
  let lib: typeof import('./promote-draft')
  let saveDraft: typeof import('./save-draft').saveDraft

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    lib = await import('./promote-draft')
    ;({ saveDraft } = await import('./save-draft'))
  })
  afterAll(async () => {
    await db.delete(schema.project).where(eq(schema.project.organizationId, organizationId))
  })

  async function brand() {
    const slug = randomUUID()
    const [row] = await db
      .insert(schema.project)
      .values({ organizationId, slug, name: slug })
      .returning()
    return row!.id
  }
  const save = (id: string, tokens: typeof RED) =>
    saveDraft(
      null as never,
      { organization: { id: organizationId }, project: { name: 'Volbeat' }, userId: 'u' },
      id,
      tokens,
    )
  const read = async (id: string) =>
    (
      await db
        .select()
        .from(schema.configVersion)
        .where(eq(schema.configVersion.projectId, id))
        .orderBy(schema.configVersion.version)
    ).map((r) => ({ ...r }))
  const as = (note: string | null = null) => ({
    version: 1,
    publishedAt: new Date(),
    publishedBy: 'u',
    publishedByEmail: null,
    note,
    acceptedWarnings: null,
  })
  type Row = Awaited<ReturnType<typeof read>>[number]
  const promote = (row: Row, note?: string) =>
    db.transaction((tx) => lib.promoteDraft(tx, row, as(note)))

  it('has the same mark for the same theme, however it was written', async () => {
    const id = await brand()
    await save(id, RED)
    const [before] = await read(id)
    await save(id, { colors: { text: '#111111', primary: '#aa0033' } })
    const [again] = await read(id)
    expect(lib.revisionOf(again!)).toBe(lib.revisionOf(before!))
    await save(id, BLUE)
    expect(lib.revisionOf((await read(id))[0]!)).not.toBe(lib.revisionOf(before!))
  })

  it('stores the note in the same step', async () => {
    const id = await brand()
    await save(id, RED)
    await promote((await read(id))[0]!, 'New colour for spring')
    expect(await read(id)).toMatchObject([{ status: 'published', note: 'New colour for spring' }])
  })

  it('refuses a draft that was saved or published after it was read', async () => {
    const id = await brand()
    await save(id, RED)
    const [seen] = await read(id)
    await save(id, BLUE)
    await expect(promote(seen!)).rejects.toMatchObject({ data: { code: 'draft_changed' } })
    const [now] = await read(id)
    expect(now!.status).toBe('draft')
    await promote(now!)
    await expect(promote(now!)).rejects.toMatchObject({ data: { code: 'draft_changed' } })
  })

  it('never changes a version when a save and a publish meet', async () => {
    await Promise.all(Array.from({ length: 4 }, () => db.execute(sql`select pg_sleep(0.05)`)))
    for (let round = 0; round < 8; round += 1) {
      const id = await brand()
      await save(id, RED)
      const [seen] = await read(id)
      const [published] = await Promise.allSettled([promote(seen!), save(id, BLUE)])
      const rows = await read(id)
      if (published.status === 'fulfilled') {
        expect(rows).toMatchObject([
          { status: 'published', tokensJson: RED },
          { status: 'draft', tokensJson: BLUE },
        ])
      } else {
        expect(rows).toMatchObject([{ status: 'draft', tokensJson: BLUE }])
      }
    }
  })

  it('makes a new draft when the one it read was published before it was written', async () => {
    const id = await brand()
    await save(id, RED)
    const [seen] = await read(id)
    let saving!: Promise<unknown>
    await db.transaction(async (tx) => {
      await lib.promoteDraft(tx, seen!, as())
      // It reads the draft now and then waits for this transaction to end.
      saving = save(id, BLUE)
      await tx.execute(sql`select pg_sleep(0.3)`)
    })
    await saving
    expect(await read(id)).toMatchObject([
      { status: 'published', tokensJson: RED },
      { status: 'draft', version: 2, tokensJson: BLUE },
    ])
  })
})
