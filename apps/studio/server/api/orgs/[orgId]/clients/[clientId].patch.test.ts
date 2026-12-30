import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG } from '~~/tests/helpers/endpoint-fixtures'

// Who may rename a client, and the log. What is stored: clients.pg.test.ts.

vi.mock('h3', () => mockH3())
vi.mock('~~/server/db', () => ({ db: {} }))
const audited = vi.fn()
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: (_event: unknown, entry: unknown) => audited(entry),
}))
const renameClient = vi.fn()
vi.mock('~~/server/lib/clients', async (actual) => ({
  ...(await actual<typeof import('~~/server/lib/clients')>()),
  renameClient: (...a: unknown[]) => renameClient(...a),
}))
const requireOrgRole = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  orgRoleHelpers: {},
  requireOrgRole: (...a: unknown[]) => requireOrgRole(...a),
}))

type Handler = (e: unknown) => Promise<unknown>
const patch = (await import('./[clientId].patch')).default as unknown as Handler
const clientId = '00000000-0000-4000-8000-00000000000a'
const event = (body: unknown) =>
  fakeEvent({
    params: { orgId: ORG.id, clientId },
    body,
    context: { auth: { sub: 'user-1', tenant: ORG.id } },
  })
const no = Object.assign(new Error('no'), { statusCode: 403 })

beforeEach(() => {
  vi.clearAllMocks()
  requireOrgRole.mockResolvedValue({})
  renameClient.mockResolvedValue({ id: clientId, name: 'New', previous: 'Old' })
})

describe('PATCH /api/orgs/[orgId]/clients/[clientId]', () => {
  it('needs a manager', async () => {
    requireOrgRole.mockRejectedValue(no)
    await expect(patch(event({ name: 'New' }))).rejects.toMatchObject({ statusCode: 403 })
    expect(requireOrgRole).toHaveBeenCalledWith(expect.anything(), ORG.id, 'manager')
    expect(renameClient).not.toHaveBeenCalled()
  })

  it.each([[{}], [{ name: ' ' }], [{ name: 'x'.repeat(121) }]])('refuses %j', async (body) => {
    await expect(patch(event(body))).rejects.toMatchObject({ statusCode: 400 })
    expect(renameClient).not.toHaveBeenCalled()
  })

  it('writes both names in the log, and nothing when the name is the same', async () => {
    await expect(patch(event({ name: ' New ' }))).resolves.toEqual({ id: clientId, name: 'New' })
    expect(renameClient).toHaveBeenCalledWith(ORG.id, clientId, 'New')
    expect(audited).toHaveBeenCalledExactlyOnceWith({
      organizationId: ORG.id,
      action: 'client.renamed',
      targetType: 'client',
      targetId: clientId,
      targetLabel: 'New',
      before: { name: 'Old' },
      after: { name: 'New' },
    })
    renameClient.mockResolvedValue({ id: clientId, name: 'New', previous: 'New' })
    await patch(event({ name: 'New' }))
    expect(audited).toHaveBeenCalledOnce()
  })
})
