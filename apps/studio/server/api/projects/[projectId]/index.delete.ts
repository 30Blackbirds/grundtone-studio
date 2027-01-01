import { createError, defineEventHandler, getRouterParam, readBody, setResponseStatus } from 'h3'
import { z } from 'zod'
import { recordAuditEvent } from '~~/server/lib/audit'
import { deleteBrand } from '~~/server/lib/delete-brand'
import { requireProjectAccess } from '~~/server/lib/project-access'

const bodySchema = z.object({ name: z.string().trim() })

defineRouteMeta({
  openAPI: {
    summary: 'Deletes a brand with its keys, versions and files. Needs admin.',
    description:
      'Send the name of the brand, or the answer is `400` (wrong_name). The keys stop at once; the ' +
      'files and what the CDN keeps follow, and are tried again until they are gone. The activity ' +
      'and the confirmations of font licences stay for their set time. `204` when it is done. It ' +
      'cannot be undone. Needs admin.',
    tags: ['Projects'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  const access = await requireProjectAccess(event, projectId, 'owner')

  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success || parsed.data.name !== access.project.name) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Send the name of the brand to delete it',
      data: { code: 'wrong_name' },
    })
  }

  const deleted = await deleteBrand(access.project)
  if (!deleted) throw createError({ statusCode: 404, statusMessage: 'Project not found' })

  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: 'project.deleted',
    targetType: 'project',
    targetId: projectId,
    targetLabel: access.project.name,
    before: { name: access.project.name, slug: access.project.slug, ...deleted },
  })
  setResponseStatus(event, 204)
  return null
})
