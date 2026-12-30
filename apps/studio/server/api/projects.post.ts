import { eq } from 'drizzle-orm'
import { createError, defineEventHandler, readBody } from 'h3'
import { z } from 'zod'
import { BRAND_NAME_MAX } from '~~/lib/limits'
import { db } from '~~/server/db'
import { project } from '~~/server/db/schema'
import { recordAuditEvent } from '~~/server/lib/audit'
import { evaluateProjectQuota, getStudioEntitlements } from '~~/server/lib/entitlements'
import { recordQuotaDenial, recordQuotaFailOpen } from '~~/server/lib/metrics'
import { requireAuthedRequest, requireOrg } from '~~/server/lib/org-request'
import { grantProjectRole, linkProjectToOrg } from '~~/server/lib/authorizer'
import { createBrand } from '~~/server/lib/create-brand'
import { recordDraftSaved } from '~~/server/lib/save-draft'
import { seedsSchema } from '~~/server/lib/tokens'
import { SLUG_MAX } from '~~/utils/slug'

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
  organizationSlug: z.string().min(1),
})

defineRouteMeta({
  openAPI: {
    summary:
      'Opretter et projekt, linker det til org i PDP og gør opretteren til projekt-admin (rollback ved PDP-fejl).',
    description:
      'Opretter et projekt, linker det til org i PDP og gør opretteren til projekt-admin. Ruller DB-indsættelsen tilbage ved PDP-fejl. Med `seeds` (1-3 brandfarver) gemmes et helt tema som første kladde i samme skridt. Uden `slug` laves adressen af navnet, med et tal hvis den er taget. Et navn teamet allerede bruger giver 409 `name_taken`, en optaget adresse 409 `slug_taken`.',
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

  // Free-tier project quota (kontrakt: .orchestration/STUDIO-KVOTE-
  // ENTITLEMENTS-KONTRAKT.md). The limit comes from account, the count lives
  // here. Fails open when entitlements are unavailable — existing behaviour is
  // untouched until account's API is live, and no org can be locked out by an
  // outage. Only CREATION is gated; existing projects are never affected.
  const entitlements = await getStudioEntitlements(org.id)
  const projectCount = await db.$count(project, eq(project.organizationId, org.id))
  const verdict = evaluateProjectQuota(entitlements, projectCount)
  // Metrics-spec: fail_open counts only TRUE unavailability. The self-host
  // provider always answers, so null is an installed provider that could not.
  if (entitlements === null) {
    recordQuotaFailOpen('studio.projects', 'entitlements_unavailable')
  }
  if (!verdict.allowed && verdict.reason === 'quota_exceeded') {
    recordQuotaDenial('studio.projects')
  }
  if (!verdict.allowed) {
    throw createError({
      statusCode: 403,
      statusMessage:
        verdict.reason === 'quota_exceeded'
          ? 'Project quota reached for this plan'
          : 'Organization is suspended',
      data: {
        code: verdict.reason,
        limit: verdict.reason === 'quota_exceeded' ? verdict.limit : undefined,
        planKey: entitlements?.planKey,
      },
    })
  }

  const { project: inserted, draft } = await createBrand({
    organizationId: org.id,
    name: data.name,
    slug: data.slug,
    seeds: data.seeds,
    userId: actor.sub,
  })

  // Wire the project into the PDP: link it to its org so org roles cascade, and
  // make the creator a project admin. If either write fails we roll back the row
  // (its draft goes with it) so we never leave an orphan project the creator
  // can't administer.
  try {
    await linkProjectToOrg(event, inserted.id, org.id)
    await grantProjectRole(event, inserted.id, actor.sub, 'admin')
  } catch (err) {
    await db.delete(project).where(eq(project.id, inserted.id))
    throw createError({
      statusCode: 502,
      statusMessage: 'Failed to register project permissions',
      cause: err,
    })
  }

  await recordAuditEvent(event, {
    organizationId: org.id,
    action: 'project.created',
    targetType: 'project',
    targetId: inserted.id,
    targetLabel: inserted.name,
    after: { slug: inserted.slug, name: inserted.name },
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
