import { createError, defineEventHandler, getRouterParam, setResponseStatus } from 'h3'
import { recordAuditEvent } from '~~/server/lib/audit'
import { deleteDraft } from '~~/server/lib/delete-draft'
import { requireProjectAccess } from '~~/server/lib/project-access'

defineRouteMeta({
  openAPI: {
    summary: 'Deletes the draft; what is live does not change. Needs editor.',
    description:
      'Deletes the draft and the files only the draft used. `204` when it is gone, `404` (no_draft) ' +
      'when there is none, and `409` (never_published) for a brand with nothing live. Needs editor.',
    tags: ['Config'],
  },
})

const REFUSALS = {
  no_draft: { statusCode: 404, statusMessage: 'There is no draft' },
  never_published: { statusCode: 409, statusMessage: 'The brand was never published' },
}

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  const access = await requireProjectAccess(event, projectId, 'editor')

  const deleted = await deleteDraft(projectId)
  if (typeof deleted === 'string') {
    throw createError({ ...REFUSALS[deleted], data: { code: deleted } })
  }

  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: 'config.draft_deleted',
    targetType: 'project',
    targetId: projectId,
    targetLabel: access.project.name,
    before: { version: deleted.version },
  })
  setResponseStatus(event, 204)
  return null
})
