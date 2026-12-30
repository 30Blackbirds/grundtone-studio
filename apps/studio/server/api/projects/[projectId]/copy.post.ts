import { createError, defineEventHandler, getRouterParam, readBody, setResponseStatus } from 'h3'
import { z } from 'zod'
import { FONT_LICENCE_VERSION } from '~~/lib/legal'
import { BRAND_NAME_MAX } from '~~/lib/limits'
import { recordAuditEvent } from '~~/server/lib/audit'
import { copyBrand } from '~~/server/lib/copy-brand'
import { assertRoomForBrand } from '~~/server/lib/new-brand'
import { requireAuthedRequest, requireOrg } from '~~/server/lib/org-request'
import { requireProjectAccess } from '~~/server/lib/project-access'

const bodySchema = z.object({
  name: z.string().trim().min(1).max(BRAND_NAME_MAX),
  fontLicence: z
    .object({
      // Stored as the client sent it, so it has to be the text that is shown now.
      version: z.literal(FONT_LICENCE_VERSION),
      acceptedAt: z.string().datetime({ offset: true }),
    })
    .optional(),
})

defineRouteMeta({
  openAPI: {
    summary: 'Makes a new brand with the theme of this one. Needs editor.',
    description:
      'Copies what the editor shows: the draft, or what is live when there is none. The new brand is a draft with ' +
      'files of its own. Keys, people and versions are not copied. A brand with its own font files needs ' +
      '`fontLicence`, or the answer is `400` (licence_attestation_required). Same limit and same rule for names ' +
      'as a new brand: `403` (quota_exceeded), `409` (name_taken). `502` (copy_failed) when a file could not be ' +
      'copied; then no brand is made. Needs editor of this brand and membership of its team.',
    tags: ['Projects'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  const access = await requireProjectAccess(event, projectId, 'editor')
  const { actor, data } = requireAuthedRequest(event, bodySchema, await readBody(event))
  // Who may make a brand is a question for the team, as in POST /api/projects:
  // access to one brand alone is not enough.
  await requireOrg(event, actor, access.organization.slug, 'member')
  await assertRoomForBrand(access.organization.id)

  const copy = await copyBrand(event, {
    from: access.project,
    name: data.name,
    user: { id: actor.sub, email: actor.email ?? null },
    fontLicence: data.fontLicence,
  })

  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: 'project.copied',
    targetType: 'project',
    targetId: copy.id,
    targetLabel: copy.name,
    after: {
      name: copy.name,
      slug: copy.slug,
      fromId: access.project.id,
      fromName: access.project.name,
    },
  })
  setResponseStatus(event, 201)
  return copy
})
