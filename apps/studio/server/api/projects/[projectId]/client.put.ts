import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { recordAuditEvent } from '~~/server/lib/audit'
import { clientChoice, moveBrand, recordClientCreated } from '~~/server/lib/clients'
import { requireAuthedRequest, requireOrg } from '~~/server/lib/org-request'
import { requireProjectAccess } from '~~/server/lib/project-access'

const bodySchema = z.object({ client: clientChoice.nullable() })

defineRouteMeta({
  openAPI: {
    summary: 'Moves a brand to a client, or to none. Needs editor.',
    description:
      '`client` is `{ id }` for one the team has, `{ name }` to use or make one with that name, or `null`. Keys, ' +
      'addresses and versions stay, so apps notice nothing. `404` (client_gone) when the team has no such client. ' +
      'Needs editor of the brand and membership of its team.',
    tags: ['Projects'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  const access = await requireProjectAccess(event, projectId, 'editor')
  const { actor, data } = requireAuthedRequest(event, bodySchema, await readBody(event))
  // Clients belong to the team: access to one brand alone is not enough.
  await requireOrg(event, actor, access.organization.slug, 'member')

  const organizationId = access.organization.id
  const moved = await moveBrand({ id: projectId, organizationId }, data.client)
  if (!moved) throw createError({ statusCode: 404, statusMessage: 'Project not found' })

  await recordClientCreated(event, organizationId, moved.client)
  if (moved.client?.id !== moved.previous?.id) {
    await recordAuditEvent(event, {
      organizationId,
      action: 'project.client_changed',
      targetType: 'project',
      targetId: projectId,
      targetLabel: access.project.name,
      before: { client: moved.previous?.name ?? null },
      after: { client: moved.client?.name ?? null },
    })
  }
  return { client: moved.client && { id: moved.client.id, name: moved.client.name } }
})
