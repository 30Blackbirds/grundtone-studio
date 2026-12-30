import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG, PROJECT } from '~~/tests/helpers/endpoint-fixtures'

// The refusals and the entry in the log. What is deleted: delete-brand.pg.test.ts.

vi.mock('h3', () => mockH3())
const deleteBrand = vi.fn()
vi.mock('~~/server/lib/delete-brand', () => ({
  deleteBrand: (...a: unknown[]) => deleteBrand(...a),
}))
const requireProjectAccess = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: (...a: unknown[]) => requireProjectAccess(...a),
}))
const audited = vi.fn()
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: (_event: unknown, entry: unknown) => audited(entry),
}))

const handler = (await import('./index.delete')).default as unknown as (
  e: unknown,
) => Promise<unknown>
const run = (body: unknown) => handler(fakeEvent({ params: { projectId: PROJECT.id }, body }))

beforeEach(() => {
  vi.clearAllMocks()
  requireProjectAccess.mockResolvedValue({ organization: ORG, project: PROJECT, userId: 'u' })
  deleteBrand.mockResolvedValue({ keys: 2, versions: 7 })
})

describe('DELETE /api/projects/[projectId]', () => {
  it('needs an admin, and deletes nothing for anybody else', async () => {
    requireProjectAccess.mockRejectedValue(Object.assign(new Error('no'), { statusCode: 403 }))
    await expect(run({ name: PROJECT.name })).rejects.toMatchObject({ statusCode: 403 })
    expect(requireProjectAccess).toHaveBeenCalledWith(expect.anything(), PROJECT.id, 'admin')
    expect(deleteBrand).not.toHaveBeenCalled()
  })

  it.each([[undefined], [{}], [{ name: '' }], [{ name: 'Another' }]])(
    'deletes nothing without the name: %j',
    async (body) => {
      await expect(run(body)).rejects.toMatchObject({
        statusCode: 400,
        data: { code: 'wrong_name' },
      })
      expect(deleteBrand).not.toHaveBeenCalled()
    },
  )

  it('writes in the log what was deleted', async () => {
    await expect(run({ name: PROJECT.name })).resolves.toBeNull()
    expect(deleteBrand).toHaveBeenCalledWith(PROJECT)
    expect(audited).toHaveBeenCalledExactlyOnceWith({
      organizationId: ORG.id,
      action: 'project.deleted',
      targetType: 'project',
      targetId: PROJECT.id,
      targetLabel: PROJECT.name,
      before: { name: PROJECT.name, slug: PROJECT.slug, keys: 2, versions: 7 },
    })
  })

  it('answers 404 when somebody else was faster', async () => {
    deleteBrand.mockResolvedValue(undefined)
    await expect(run({ name: PROJECT.name })).rejects.toMatchObject({ statusCode: 404 })
    expect(audited).not.toHaveBeenCalled()
  })
})
