import { defineEventHandler } from 'h3'
import { recordAuditEvent } from '~~/server/lib/audit'
import { clientParams, deleteClient } from '~~/server/lib/clients'
import { requireOrgRole } from '~~/server/lib/project-access'

defineRouteMeta({
  openAPI: {
    summary: 'Deletes a client that has no brands. Needs owner of the team.',
    description:
      '`409` (client_not_empty) while a brand belongs to it. `404` (client_gone) when the team has no such client.',
    tags: ['Org'],
  },
})

export default defineEventHandler(async (event) => {
  const { orgId, clientId } = clientParams(event)
  await requireOrgRole(event, orgId, 'owner')

  const deleted = await deleteClient(orgId, clientId, {
    actorUserId: event.context.auth?.sub,
    actorEmail: event.context.auth?.email,
  })
  await recordAuditEvent(event, {
    organizationId: orgId,
    action: 'client.deleted',
    targetType: 'client',
    targetId: clientId,
    targetLabel: deleted.name,
  })
  return { id: deleted.id }
})
