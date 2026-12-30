import { defineEventHandler, readBody } from 'h3'
import { z } from 'zod'
import { recordAuditEvent } from '~~/server/lib/audit'
import { clientName, clientParams, renameClient } from '~~/server/lib/clients'
import { requireAuthedRequest } from '~~/server/lib/org-request'
import { requireOrgRole } from '~~/server/lib/project-access'

const bodySchema = z.object({ name: clientName })

defineRouteMeta({
  openAPI: {
    summary: 'Renames a client. Needs manager of the team.',
    description:
      'Its brands stay under it. `409` (client_name_taken) when another client in the team has the name, whatever ' +
      'the case. `404` (client_gone) when the team has no such client.',
    tags: ['Org'],
  },
})

export default defineEventHandler(async (event) => {
  const { orgId, clientId } = clientParams(event)
  await requireOrgRole(event, orgId, 'manager')
  const { data } = requireAuthedRequest(event, bodySchema, await readBody(event))

  const { previous, ...renamed } = await renameClient(orgId, clientId, data.name)
  if (previous !== renamed.name) {
    await recordAuditEvent(event, {
      organizationId: orgId,
      action: 'client.renamed',
      targetType: 'client',
      targetId: clientId,
      targetLabel: renamed.name,
      before: { name: previous },
      after: { name: renamed.name },
    })
  }
  return renamed
})
