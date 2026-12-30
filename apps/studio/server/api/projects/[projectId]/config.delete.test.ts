import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG, PROJECT } from '~~/tests/helpers/endpoint-fixtures'

// The refusals and the entry in the log. What is deleted: delete-draft.pg.test.ts.

vi.mock('h3', () => mockH3())
const deleteDraft = vi.fn()
vi.mock('~~/server/lib/delete-draft', () => ({
  deleteDraft: (...a: unknown[]) => deleteDraft(...a),
}))
const requireProjectAccess = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: (...a: unknown[]) => requireProjectAccess(...a),
}))
const auditEvents: unknown[] = []
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: (_event: unknown, entry: unknown) => {
    auditEvents.push(entry)
    return Promise.resolve()
  },
}))

const handler = (await import('./config.delete')).default as unknown as (
  e: unknown,
) => Promise<unknown>
const run = () => handler(fakeEvent({ params: { projectId: PROJECT.id } }))

beforeEach(() => {
  vi.clearAllMocks()
  auditEvents.length = 0
  requireProjectAccess.mockResolvedValue({ organization: ORG, project: PROJECT, userId: 'u' })
  deleteDraft.mockResolvedValue({ version: 4 })
})

describe('DELETE /api/projects/[projectId]/config', () => {
  it('needs an editor, and deletes nothing for anybody else', async () => {
    requireProjectAccess.mockRejectedValue(Object.assign(new Error('no'), { statusCode: 403 }))
    await expect(run()).rejects.toMatchObject({ statusCode: 403 })
    expect(requireProjectAccess).toHaveBeenCalledWith(expect.anything(), PROJECT.id, 'editor')
    expect(deleteDraft).not.toHaveBeenCalled()
  })

  it('is written in the log', async () => {
    await expect(run()).resolves.toBeNull()
    expect(auditEvents).toEqual([
      expect.objectContaining({
        action: 'config.draft_deleted',
        targetId: PROJECT.id,
        before: { version: 4 },
      }),
    ])
  })

  it.each([
    ['no_draft', 404],
    ['never_published', 409],
  ])('answers %s with %i, and writes nothing in the log', async (code, statusCode) => {
    deleteDraft.mockResolvedValue(code)
    await expect(run()).rejects.toMatchObject({ statusCode, data: { code } })
    expect(auditEvents).toEqual([])
  })
})
