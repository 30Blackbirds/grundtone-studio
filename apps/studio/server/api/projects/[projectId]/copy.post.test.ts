import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FONT_LICENCE_VERSION } from '~~/lib/legal'
import { fakeEvent, mockH3, ORG, PROJECT } from '~~/tests/helpers/endpoint-fixtures'

// Who may, what is refused and the entry in the log. The copy: copy-brand.pg.test.ts.

vi.mock('h3', () => mockH3())
const calls: string[] = []
const refuse: Record<string, { statusCode: number } | undefined> = {}
const step = (name: string) => async () => {
  calls.push(name)
  if (refuse[name]) throw Object.assign(new Error(name), refuse[name])
}
const access = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: async (...a: unknown[]) => {
    access(...a)
    await step('access')()
    return { organization: ORG, project: PROJECT, userId: 'user-1' }
  },
}))
const org = vi.fn()
vi.mock('~~/server/lib/org-request', async (original) => ({
  requireAuthedRequest: (await original<typeof import('~~/server/lib/org-request')>())
    .requireAuthedRequest,
  requireOrg: async (...a: unknown[]) => {
    org(...a.slice(2))
    await step('team')()
  },
}))
const room = vi.fn()
vi.mock('~~/server/lib/new-brand', () => ({
  assertRoomForBrand: async (id: string) => {
    room(id)
    await step('room')()
  },
}))
const copyBrand = vi.fn()
vi.mock('~~/server/lib/copy-brand', () => ({
  copyBrand: (_e: unknown, input: unknown) => copyBrand(input),
}))
const audited = vi.fn()
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: (_e: unknown, entry: unknown) => audited(entry),
}))

const handler = (await import('./copy.post')).default as unknown as (
  e: ReturnType<typeof fakeEvent>,
) => Promise<unknown>
const eventOf = (body: unknown) =>
  fakeEvent({
    params: { projectId: PROJECT.id },
    body: body as Record<string, unknown>,
    context: { auth: { sub: 'user-1', tenant: ORG.id, email: 'user-1@acme.test' } },
  })
const COPY = { id: 'copy-1', name: 'Outlet', slug: 'outlet' }

beforeEach(() => {
  vi.clearAllMocks()
  calls.length = 0
  for (const k of Object.keys(refuse)) refuse[k] = undefined
  copyBrand.mockResolvedValue(COPY)
})

describe('POST /api/projects/[projectId]/copy', () => {
  it.each(['access', 'team', 'room'])('copies nothing when %s is refused', async (what) => {
    refuse[what] = { statusCode: 403 }
    await expect(handler(eventOf({ name: 'Outlet' }))).rejects.toMatchObject({ statusCode: 403 })
    expect(copyBrand).not.toHaveBeenCalled()
    expect(audited).not.toHaveBeenCalled()
  })

  it('asks for editor of the brand, membership of its team, and room for one more', async () => {
    await handler(eventOf({ name: 'Outlet' }))
    expect(access).toHaveBeenCalledWith(expect.anything(), PROJECT.id, 'editor')
    expect(org).toHaveBeenCalledWith(ORG.slug, 'member')
    expect(room).toHaveBeenCalledWith(ORG.id)
  })

  it.each([
    [{}],
    [{ name: ' ' }],
    [{ name: 'x'.repeat(121) }],
    [{ name: 'Outlet', fontLicence: { version: 'other', acceptedAt: '2026-12-30T10:00:00Z' } }],
    [{ name: 'Outlet', fontLicence: { version: FONT_LICENCE_VERSION, acceptedAt: 'today' } }],
  ])('400s on %j', async (body) => {
    await expect(handler(eventOf(body))).rejects.toMatchObject({ statusCode: 400 })
    expect(copyBrand).not.toHaveBeenCalled()
  })

  it('answers with the copy, and says in the log what it was made from', async () => {
    const event = eventOf({
      name: ' Outlet ',
      fontLicence: { version: FONT_LICENCE_VERSION, acceptedAt: '2026-12-30T10:00:00Z' },
    })
    await expect(handler(event)).resolves.toEqual(COPY)
    expect(event.responseStatus).toBe(201)
    expect(copyBrand).toHaveBeenCalledWith({
      from: PROJECT,
      name: 'Outlet',
      user: { id: 'user-1', email: 'user-1@acme.test' },
      fontLicence: { version: FONT_LICENCE_VERSION, acceptedAt: '2026-12-30T10:00:00Z' },
    })
    expect(audited).toHaveBeenCalledExactlyOnceWith({
      organizationId: ORG.id,
      action: 'project.copied',
      targetType: 'project',
      targetId: 'copy-1',
      targetLabel: 'Outlet',
      after: { name: 'Outlet', slug: 'outlet', fromId: PROJECT.id, fromName: PROJECT.name },
    })
  })
})
