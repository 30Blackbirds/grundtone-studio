import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG } from '~~/tests/helpers/endpoint-fixtures'

// The client in the body, and the log. What is stored: clients.pg.test.ts.

vi.mock('h3', () => mockH3())
vi.mock('~~/server/db', () => ({ db: {} }))
const steps: { action: string; after?: object }[] = []
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: async (_event: unknown, entry: { action: string }) => void steps.push(entry),
}))
vi.mock('~~/server/lib/org-lookup', () => ({
  lookupOrgBySlug: () =>
    Promise.resolve({ ...ORG, members: [{ userId: 'user-1', role: 'member' }] }),
}))
const createBrand = vi.fn()
vi.mock('~~/server/lib/create-brand', () => ({
  createBrand: (...a: unknown[]) => createBrand(...a),
}))
const openToTeam = vi.fn()
vi.mock('~~/server/lib/new-brand', () => ({
  assertRoomForBrand: async () => {},
  openToTeam: (...a: unknown[]) => openToTeam(...a),
}))

const handler = (await import('./projects.post')).default as unknown as (
  e: unknown,
) => Promise<unknown>
const run = (client?: unknown) =>
  handler(
    fakeEvent({
      body: { name: 'Sort Sol', organizationSlug: ORG.slug, client },
      context: { auth: { sub: 'user-1', tenant: ORG.id } },
    }),
  )
const made = (created: boolean) => ({
  project: { id: 'p1', slug: 'sort-sol', name: 'Sort Sol' },
  client: { id: 'c1', name: 'Perron Nord', created },
  draft: null,
})

beforeEach(() => {
  steps.length = 0
  createBrand.mockReset().mockResolvedValue(made(true))
  openToTeam.mockReset().mockResolvedValue(undefined)
})

describe('POST /api/projects with a client', () => {
  it('gives the client on, and writes a new one in the log', async () => {
    await run({ name: ' Perron Nord ' })
    expect(createBrand.mock.calls[0]![0].client).toEqual({ name: 'Perron Nord' })
    expect(steps.map((s) => s.action)).toEqual(['client.created', 'project.created'])
    expect(steps[1]!.after).toMatchObject({ client: 'Perron Nord' })
  })

  it('writes only the brand when the client was there', async () => {
    createBrand.mockResolvedValue(made(false))
    await run({ name: 'Perron Nord' })
    expect(steps.map((s) => s.action)).toEqual(['project.created'])
  })

  it('has the new client in the log also when the brand is taken away again', async () => {
    openToTeam.mockRejectedValue(new Error('down'))
    await expect(run({ name: 'Perron Nord' })).rejects.toThrow('down')
    expect(steps.map((s) => s.action)).toEqual(['client.created'])
  })

  it('refuses a client that is neither one the team has nor a name', async () => {
    await expect(run({ id: 'x' })).rejects.toMatchObject({ statusCode: 400 })
    expect(createBrand).not.toHaveBeenCalled()
  })
})
