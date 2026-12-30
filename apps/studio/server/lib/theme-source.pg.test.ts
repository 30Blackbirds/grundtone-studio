import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { renderTokensCss } from './css-renderer'
import type { Tokens } from './tokens'

// Saving and reading a theme against a REAL Postgres: a brand from before brand
// colours were stored must come back exactly as it was.
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL && process.env.CI) {
  throw new Error('DATABASE_URL is not visible to the test process in CI')
}
vi.mock('~~/server/lib/audit', () => ({ recordAuditEvent: () => Promise.resolve() }))

const organizationId = `ts-${randomUUID()}`
const OLD: Tokens = {
  colors: { text: '#111827', primary: 'rebeccapurple', surface: '#fff' },
  dark: { colors: { primary: '#c4b5fd' } },
  radius: { md: '0.5rem' },
}

describe.skipIf(!DATABASE_URL)('theme source (real Postgres)', () => {
  let db: typeof import('~~/server/db').db
  let schema: typeof import('~~/server/db/schema')
  let saveDraft: typeof import('./save-draft').saveDraft
  let loadTokenSource: typeof import('./token-source').loadTokenSource

  beforeAll(async () => {
    ;({ db } = await import('~~/server/db'))
    schema = await import('~~/server/db/schema')
    ;({ saveDraft } = await import('./save-draft'))
    ;({ loadTokenSource } = await import('./token-source'))
  })
  afterAll(async () => {
    await db.delete(schema.project).where(eq(schema.project.organizationId, organizationId))
  })

  async function brand(status: 'draft' | 'published') {
    const slug = randomUUID()
    const [row] = await db
      .insert(schema.project)
      .values({ organizationId, slug, name: slug })
      .returning()
    // As the version before this one wrote it: it does not name the new column.
    const [version] = await db
      .insert(schema.configVersion)
      .values({ projectId: row!.id, version: 1, tokensJson: OLD, status })
      .returning()
    if (status === 'published') {
      await db
        .insert(schema.activeVersion)
        .values({ projectId: row!.id, configVersionId: version!.id, activatedBy: 'u' })
    }
    return row!.id
  }
  const save = (id: string, input: Parameters<typeof saveDraft>[3]) =>
    saveDraft(
      null as never,
      { organization: { id: organizationId }, project: { name: 'Sort Sol Shop' }, userId: 'u' },
      id,
      input,
    )

  it.each(['draft', 'published'] as const)(
    'an old brand (%s) gives the same bytes when it is opened and saved again',
    async (status) => {
      const id = await brand(status)
      const from = status === 'draft' ? 'draft' : 'active'
      const before = (await loadTokenSource(id, from))!
      expect(before.source).toBeNull()
      const after = await save(id, before.tokens)
      expect(after.themeSource).toBeNull()
      expect(JSON.stringify(after.tokensJson)).toBe(JSON.stringify(before.tokens))
      expect(renderTokensCss(after.tokensJson as Tokens)).toBe(renderTokensCss(before.tokens))
      // The same as what is live, so there is nothing to publish.
      expect(after.sameAsLive).toBe(status === 'published')
    },
  )

  it('choosing brand colours changes the draft and not the live version', async () => {
    const id = await brand('published')
    const live = await loadTokenSource(id, 'active')
    const source = {
      seeds: { primary: '#0059b3' },
      overrides: { light: { text: '#333' }, dark: {} },
    }
    await save(id, source)
    const draft = (await loadTokenSource(id, 'draft'))!
    expect(draft.source).toEqual(source)
    expect(Object.keys(draft.tokens.dark!.colors!)).toHaveLength(42)
    expect(await loadTokenSource(id, 'active')).toEqual(live)
  })

  it('a script that sends the finished tokens back keeps the brand colours', async () => {
    const id = await brand('draft')
    await save(id, { seeds: { primary: '#0059b3' }, overrides: { light: {}, dark: {} } })
    const { tokens } = (await loadTokenSource(id, 'draft'))!
    await save(id, { ...tokens, colors: { ...tokens.colors, text: '#222222' } })
    expect((await loadTokenSource(id, 'draft'))!.source).toEqual({
      seeds: { primary: '#0059b3' },
      overrides: { light: { text: '#222222' }, dark: {} },
    })
  })
})
