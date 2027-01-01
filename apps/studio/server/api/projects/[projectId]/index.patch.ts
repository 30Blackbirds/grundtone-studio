import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { BRAND_NAME_MAX } from '~~/lib/limits'
import { recordAuditEvent } from '~~/server/lib/audit'
import { requireProjectAccess, seesTeam } from '~~/server/lib/project-access'
import { renameBrand } from '~~/server/lib/rename-brand'

const bodySchema = z.object({ name: z.string().trim().min(1).max(BRAND_NAME_MAX) })

defineRouteMeta({
  openAPI: {
    summary: 'Renames a brand. Its address, keys and files stay. Needs editor.',
    description:
      'Changes the name and nothing else, so links and apps keep working. `409` (name_taken) when ' +
      'another brand in the team has the name, whatever the case. Needs editor and a role in the team.',
    tags: ['Projects'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  const access = await requireProjectAccess(event, projectId, 'editor')

  // The answer says whether a name is taken, and the other brands are not theirs to know.
  if (!(await seesTeam(event, access.organization.id))) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Requires a role in the team',
      data: { code: 'org_role_rule' },
    })
  }

  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message })
  }

  const renamed = await renameBrand(
    { id: projectId, organizationId: access.organization.id },
    parsed.data.name,
  )
  if (!renamed) throw createError({ statusCode: 404, statusMessage: 'Project not found' })

  if (renamed.name !== access.project.name) {
    await recordAuditEvent(event, {
      organizationId: access.organization.id,
      action: 'project.renamed',
      targetType: 'project',
      targetId: projectId,
      targetLabel: renamed.name,
      before: { name: access.project.name },
      after: { name: renamed.name },
    })
  }
  return renamed
})
