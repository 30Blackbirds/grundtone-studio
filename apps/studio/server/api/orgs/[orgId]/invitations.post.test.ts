import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3 } from '~~/tests/helpers/endpoint-fixtures'

// The route's own half: who may call it, what it hands to the operation. What
// the operation writes (org_member, the audit row, the order against auth) is
// measured in server/lib/org-membership.pg.test.ts.

vi.mock('h3', () => mockH3())

const op = vi.fn()
vi.mock('~~/server/lib/org-membership', () => ({
  membershipDeps: async () => 'DEPS',
  inviteMember: (...a: unknown[]) => op(...a),
}))

let orgRole: string | null = 'owner'
const requireOrgRole = vi.fn()
vi.mock('~~/server/lib/project-access', () => {
  const ORG_ROLES = ['viewer', 'editor', 'owner'] as const
  return {
    ORG_ROLES,
    requireOrgRole: (...a: unknown[]) => {
      requireOrgRole(...a)
      const min = a[2] as string
      if (!orgRole || ORG_ROLES.indexOf(orgRole as never) < ORG_ROLES.indexOf(min as never)) {
        throw Object.assign(new Error(`Requires org:${min}`), { statusCode: 403 })
      }
      return Promise.resolve({ userId: 'u-1', organizationId: a[1], role: orgRole })
    },
  }
})

const SAME_ORIGIN = {
  origin: 'https://studio.test',
  host: 'studio.test',
  'x-forwarded-proto': 'https',
}

const { default: handler } = await import('./invitations.post')

beforeEach(() => {
  op.mockReset()
  op.mockResolvedValue({ ok: true })
})

describe('POST /api/orgs/:orgId/invitations', () => {
  it('hands the caller’s role and the body to the operation', async () => {
    const body = { email: 'a@example.test', role: 'viewer' }
    const event = fakeEvent({
      headers: SAME_ORIGIN,
      params: { orgId: 'org-1' },
      body,
      context: { auth: { sub: 'u-1', tenant: 'org-1' } },
    })
    await handler(event as never)
    expect(op).toHaveBeenCalledWith('DEPS', event, 'owner', 'org-1', body)
  })

  const ID = '00000000-0000-4000-8000-00000000000a'
  const send = (body: unknown) =>
    handler(
      fakeEvent({
        headers: SAME_ORIGIN,
        params: { orgId: 'org-1' },
        body,
        context: { auth: { sub: 'u-1', tenant: 'org-1' } },
      }) as never,
    )

  it.each([
    { role: 'owner' },
    { role: 'editor', clientIds: [ID] },
    { role: 'owner', projectIds: [ID] },
  ])('takes %j', async (what) => {
    const body = { email: 'a@example.test', ...what }
    await send(body)
    expect(op.mock.calls[0]![4]).toEqual(body)
  })

  it.each([
    { role: 'manager' },
    { role: 'editor', clientIds: [] },
    { role: 'editor', clientIds: ['x'] },
  ])('refuses %j', async (what) => {
    await expect(send({ email: 'a@example.test', ...what })).rejects.toMatchObject({
      statusCode: 400,
    })
    expect(op).not.toHaveBeenCalled()
  })

  it.each(['viewer', 'editor'])('%s: 403, and the operation is never called', async (role) => {
    orgRole = role
    await expect(
      handler(
        fakeEvent({
          headers: SAME_ORIGIN,
          params: { orgId: 'org-1' },
          body: { email: 'a@example.test', role: 'viewer' },
          context: { auth: { sub: 'u-1', tenant: 'org-1' } },
        }) as never,
      ),
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(op).not.toHaveBeenCalled()
    orgRole = 'owner'
  })

  // 🔴 Per route: a page on another origin is refused before anything runs.
  it('a cross-origin request is 403 cross_origin, and the operation is never called', async () => {
    const event = fakeEvent({
      headers: { origin: 'https://evil.test', host: 'studio.test', 'x-forwarded-proto': 'https' },
      params: { orgId: 'org-1' },
      body: { email: 'a@example.test', role: 'viewer' },
      context: { auth: { sub: 'u-1', tenant: 'org-1' } },
    })
    await expect(handler(event as never)).rejects.toMatchObject({
      statusCode: 403,
      data: { code: 'cross_origin' },
    })
    expect(op).not.toHaveBeenCalled()
  })

  it('no Origin at all is refused too', async () => {
    const event = fakeEvent({
      headers: { host: 'studio.test' },
      params: { orgId: 'org-1' },
      body: { email: 'a@example.test', role: 'viewer' },
      context: { auth: { sub: 'u-1', tenant: 'org-1' } },
    })
    await expect(handler(event as never)).rejects.toMatchObject({ statusCode: 403 })
    expect(op).not.toHaveBeenCalled()
  })
})
