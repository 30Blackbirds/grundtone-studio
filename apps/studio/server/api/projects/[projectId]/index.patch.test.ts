import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG, PROJECT } from '~~/tests/helpers/endpoint-fixtures'

// The refusals and the entry in the log. What is stored: rename-brand.pg.test.ts.

vi.mock('h3', () => mockH3())
const renameBrand = vi.fn()
vi.mock('~~/server/lib/rename-brand', () => ({
  renameBrand: (...a: unknown[]) => renameBrand(...a),
}))
let inTeam = true
const requireProjectAccess = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: (...a: unknown[]) => requireProjectAccess(...a),
  seesTeam: async () => inTeam,
}))
const audited = vi.fn()
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: (_event: unknown, entry: unknown) => audited(entry),
}))

const handler = (await import('./index.patch')).default as unknown as (
  e: unknown,
) => Promise<unknown>
const run = (body: unknown) => handler(fakeEvent({ params: { projectId: PROJECT.id }, body }))

beforeEach(() => {
  vi.clearAllMocks()
  requireProjectAccess.mockResolvedValue({ organization: ORG, project: PROJECT, userId: 'u' })
  renameBrand.mockImplementation(async (_brand, name) => ({ id: PROJECT.id, slug: 'main', name }))
})

describe('PATCH /api/projects/[projectId]', () => {
  it('needs an editor, and renames nothing for anybody else', async () => {
    requireProjectAccess.mockRejectedValue(Object.assign(new Error('no'), { statusCode: 403 }))
    await expect(run({ name: 'Volbeat' })).rejects.toMatchObject({ statusCode: 403 })
    expect(requireProjectAccess).toHaveBeenCalledWith(expect.anything(), PROJECT.id, 'editor')
    expect(renameBrand).not.toHaveBeenCalled()
  })

  it.each([[undefined], [{}], [{ name: '  ' }], [{ name: 'x'.repeat(121) }], [{ name: 7 }]])(
    'refuses %j',
    async (body) => {
      await expect(run(body)).rejects.toMatchObject({ statusCode: 400 })
      expect(renameBrand).not.toHaveBeenCalled()
    },
  )

  it('🔴 is not told whether a name is taken by someone with only this brand', async () => {
    inTeam = false
    await expect(run({ name: 'Volbeat' })).rejects.toMatchObject({ statusCode: 403 })
    inTeam = true
    expect(renameBrand).not.toHaveBeenCalled()
  })

  it('writes both names in the log', async () => {
    await expect(run({ name: ' Volbeat ' })).resolves.toMatchObject({ name: 'Volbeat' })
    expect(renameBrand).toHaveBeenCalledWith({ id: PROJECT.id, organizationId: ORG.id }, 'Volbeat')
    expect(audited).toHaveBeenCalledExactlyOnceWith({
      organizationId: ORG.id,
      action: 'project.renamed',
      targetType: 'project',
      targetId: PROJECT.id,
      targetLabel: 'Volbeat',
      before: { name: PROJECT.name },
      after: { name: 'Volbeat' },
    })
  })

  it('writes nothing in the log when the name is the same', async () => {
    await run({ name: PROJECT.name })
    expect(audited).not.toHaveBeenCalled()
  })

  it('answers 404 when the brand was deleted meanwhile', async () => {
    renameBrand.mockResolvedValue(undefined)
    await expect(run({ name: 'Volbeat' })).rejects.toMatchObject({ statusCode: 404 })
    expect(audited).not.toHaveBeenCalled()
  })
})
