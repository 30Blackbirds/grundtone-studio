import { defineEventHandler, readBody } from 'h3'
import { z } from 'zod'
import { BRAND_NAME_MAX } from '~~/lib/limits'
import { recordAuditEvent } from '~~/server/lib/audit'
import { requireAuthedRequest, requireOrg } from '~~/server/lib/org-request'
import { clientChoice, recordClientCreated } from '~~/server/lib/clients'
import { createBrand } from '~~/server/lib/create-brand'
import { assertRoomForBrand, openToTeam } from '~~/server/lib/new-brand'
import { recordDraftSaved } from '~~/server/lib/save-draft'
import { seedsSchema } from '~~/server/lib/tokens'
import { SLUG_MAX } from '~~/utils/slug'
import { finishTheme } from '~~/utils/theme-source'

const bodySchema = z.object({
  name: z.string().trim().min(1).max(BRAND_NAME_MAX),
  // Made from the name when it is left out.
  slug: z
    .string()
    .min(1)
    .max(SLUG_MAX)
    .regex(/^[a-z0-9-]+$/, 'slug must match /^[a-z0-9-]+$/')
    .optional(),
  // With brand colours the brand starts with a whole theme, saved as a draft.
  seeds: seedsSchema.optional(),
  client: clientChoice.optional(),
  organizationSlug: z.string().min(1),
})

defineRouteMeta({
  openAPI: {
    summary:
      'Opretter et projekt, linker det til org i PDP og gør opretteren til projekt-admin (rollback ved PDP-fejl).',
    description:
      'Opretter et projekt, linker det til org i PDP og gør opretteren til projekt-admin. Ruller DB-indsættelsen tilbage ved PDP-fejl. Med `seeds` (1-3 brandfarver) gemmes et helt tema som første kladde i samme skridt. Med `client` (`id` eller `name`) hører brandet til en kunde; et navn, teamet ikke har, laver kunden. Uden `slug` laves adressen af navnet, med et tal hvis den er taget. Et navn teamet allerede bruger giver 409 `name_taken`, en optaget adresse 409 `slug_taken`.',
    tags: ['Projects'],
  },
})

export default defineEventHandler(async (event) => {
  const { actor, data } = requireAuthedRequest(event, bodySchema, await readBody(event))

  // Membership is proven by the org lookup being scoped to the caller; the org
  // role gate (only admin/manager/owner create projects) is enforced by the PDP
  // — a member without create rights gets the lookup but the grant below would
  // still leave them as project admin, so we additionally require that the
  // caller actually appears in the resolved org membership. `member`-gaten
  // bærer SIK-003-defaulten (`?? false`); se org-request.ts.
  const org = await requireOrg(event, actor, data.organizationSlug, 'member')

  await assertRoomForBrand(org.id)

  const {
    project: inserted,
    client,
    draft,
  } = await createBrand({
    organizationId: org.id,
    name: data.name,
    slug: data.slug,
    client: data.client,
    theme: data.seeds && finishTheme({ seeds: data.seeds, overrides: { light: {}, dark: {} } }),
    userId: actor.sub,
  })

  // First: the client stays, also when the brand is taken away again below.
  await recordClientCreated(event, org.id, client)
  await openToTeam(event, inserted, actor.sub)

  await recordAuditEvent(event, {
    organizationId: org.id,
    action: 'project.created',
    targetType: 'project',
    targetId: inserted.id,
    targetLabel: inserted.name,
    after: {
      slug: inserted.slug,
      name: inserted.name,
      ...(client && { client: client.name }),
    },
  })
  if (draft) {
    await recordDraftSaved(
      event,
      { organization: org, project: inserted, userId: actor.sub },
      inserted.id,
      { version: draft.version, created: true, previous: null, next: draft.theme },
    )
  }

  return inserted
})
