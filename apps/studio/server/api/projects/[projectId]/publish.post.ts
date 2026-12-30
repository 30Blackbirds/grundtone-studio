import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { and, desc, eq, max } from 'drizzle-orm'
import { db } from '~~/server/db'
import { configVersion } from '~~/server/db/schema'
import { recordAuditEvent } from '~~/server/lib/audit'
import { assertBrandCapacity, claimBrandSlot } from '~~/server/lib/brand-quota'
import { notifyBrandCountChanged } from '~~/server/lib/brand-hooks'
import { goLive, missingUploads } from '~~/server/lib/live-files'
import { draftChanged, promoteDraft, revisionOf } from '~~/server/lib/promote-draft'
import { requireProjectAccess } from '~~/server/lib/project-access'
import { copyObject, paths, putObject } from '~~/server/lib/storage'
import { renderTokensCss } from '~~/server/lib/css-renderer'
import { referencedAssets } from '~~/server/lib/asset-upload'
import { curatedFontFiles, readCuratedFont } from '~~/server/lib/curated-fonts'
import { tokensSchema, type Tokens } from '~~/server/lib/tokens'
import { NOTE_MAX } from '~~/lib/limits'
import { poorPairs } from '~~/utils/contrast-pairs'

const bodySchema = z.object({
  note: z.string().trim().max(NOTE_MAX, `A note can be at most ${NOTE_MAX} characters`).optional(),
  revision: z.string().optional(),
  acceptPoorContrast: z.boolean().optional(),
})

// Publish ordering — four phases, each recoverable if the next one fails.
//
//   A. Promote draft → published in DB. Reserves the version number even
//      if subsequent steps fail, so the next publish picks N+1 (no path
//      collision in immutable storage). For a project's FIRST version this
//      transaction also creates the brand (claimBrandSlot): the cap is
//      re-checked under a per-organization lock and the active_version row is
//      written here, so a refused publish rolls back with nothing reserved.
//   B. Upload versioned archive blobs (immutable, long-cache).
//   C. Copy the archived files to current/, overwrite current.* and remove what
//      the version does not use (what customers' CDN reads; lib/live-files.ts).
//   D. Flip active_version pointer (what Studio's UI reads).
//   C and D hold a lock for the brand, so two changes at once wait for each other.
//
// Failure between phases leaves an "orphaned" published row + no pointer
// update; customers keep seeing the previous version on the CDN. A periodic
// reaper can drop status='published' rows with no active_version reference.
// The one exception is a first version: its pointer already exists after A,
// so if B or C fail the brand counts against the cap with nothing on the CDN
// until the next publish succeeds. That is the price of never letting two
// concurrent first publishes share one remaining brand slot.

defineRouteMeta({
  openAPI: {
    summary:
      'Publicerer draft → ny version (DB → versioned blobs → current blobs → active-pointer → CDN-purge); kræver editor.',
    description:
      'Publicerer den aktuelle draft som en ny version: reserverer version i DB, skriver versioned blobs, overskriver current blobs, flytter active-pointer og purger CDN. Alle felter er valgfri: `note` (højst 500 tegn) gemmes på versionen, `revision` fra config-endpointet giver 409 (draft_changed), hvis kladden er ændret siden, og er noget tekst svært at læse, svares der 422 (contrast_not_acknowledged) med farveparrene, medmindre `acceptPoorContrast` er sat; så gemmes de på versionen. Kræver editor.',
    tags: ['Publishing'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  const access = await requireProjectAccess(event, projectId, 'editor')

  // No body at all is fine: that is how it was before there was anything to send.
  const parsed = bodySchema.safeParse((await readBody(event)) || {})
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message })
  }
  const { note, revision, acceptPoorContrast } = parsed.data

  const [draft] = await db
    .select()
    .from(configVersion)
    .where(and(eq(configVersion.projectId, projectId), eq(configVersion.status, 'draft')))
    .orderBy(desc(configVersion.createdAt))
    .limit(1)

  if (!draft) {
    throw createError({ statusCode: 400, statusMessage: 'No draft to publish' })
  }

  if (revision && revision !== revisionOf(draft)) throw draftChanged()

  // Active-brand cap: a project's first publish creates a brand. This unlocked
  // check refuses early; Phase A repeats it under the lock (null = already a brand).
  const brandClaim = await assertBrandCapacity(access.organization.id, projectId)

  const validated = tokensSchema.parse(draft.tokensJson)
  const tokens = validated as Tokens

  // A warning, never a block: with the yes it always goes on. Scripts say it too,
  // or the check would only be on the screen.
  const warnings = poorPairs(tokens)
  if (warnings.length && !acceptPoorContrast) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Some text is hard to read. Send acceptPoorContrast to publish anyway',
      data: { code: 'contrast_not_acknowledged', warnings },
    })
  }

  // Before the draft is used up: a theme copied from another brand can name a
  // file that is not here, and then there would be no draft to correct.
  const lacking = await missingUploads(projectId, tokens)
  if (lacking.length > 0) {
    console.error(`[publish] the draft lacks ${lacking.join(', ')}`)
    throw createError({
      statusCode: 409,
      statusMessage: 'Files of the draft are missing',
      data: { code: 'draft_files_missing' },
    })
  }

  const json = JSON.stringify(tokens, null, 2)
  const css = renderTokensCss(tokens)

  const [{ value: maxVersion }] = await db
    .select({ value: max(configVersion.version) })
    .from(configVersion)
    .where(and(eq(configVersion.projectId, projectId), eq(configVersion.status, 'published')))
  const nextVersion = (maxVersion ?? 0) + 1

  const p = paths(projectId)

  // ─── Phase A — promote draft → published, reserving the version number ──
  const promoted = await db.transaction(async (tx) => {
    const updated = await promoteDraft(tx, draft, {
      version: nextVersion,
      publishedAt: new Date(),
      publishedBy: access.userId,
      publishedByEmail: event.context.auth?.email ?? null,
      note: note || null,
      acceptedWarnings: warnings.length ? warnings : null,
    })
    if (brandClaim) {
      await claimBrandSlot(tx, brandClaim, {
        projectId,
        configVersionId: updated.id,
        activatedBy: access.userId,
        activatedByEmail: event.context.auth?.email ?? null,
      })
    }
    return updated
  })

  // A new brand changes the org's brand count. Listeners (see brand-hooks.ts)
  // are told but not awaited: the publish never waits on them.
  if (brandClaim) notifyBrandCountChanged(access.organization.id)

  // ─── Phase B — upload immutable archive blobs ───────────────────────────
  const assets = referencedAssets(tokens)
  // Kuraterede fonte: de VALGTE vægte læses fra @fontsource-pakkerne på disk
  // og skrives ind i projektets eget fonts/-præfiks, så kurateret og custom
  // serveres uniformt via /k og CSS'ens relative url()'er bare virker.
  const slots = tokens.typography?.slots
  const curated = (
    await Promise.all(
      (['heading', 'body'] as const).map(async (slotKey) => {
        const slot = slots?.[slotKey]
        if (slot?.source !== 'curated') return []
        return Promise.all(
          curatedFontFiles(slot.family, slot.weights, slotKey).map(async (f) => ({
            name: f.name,
            body: await readCuratedFont(slot.family, f.weight),
          })),
        )
      }),
    )
  ).flat()
  await Promise.all([
    putObject(p.versionedJson(nextVersion), json, {
      contentType: 'application/json',
      cacheControl: 'public, max-age=31536000, immutable',
    }),
    putObject(p.versionedCss(nextVersion), css, {
      contentType: 'text/css',
      cacheControl: 'public, max-age=31536000, immutable',
    }),
    // Brand-assets promoveres fra draft-laget i samme fase — server-side copy,
    // binærerne rundtures aldrig gennem app-processen. Mangler en refereret
    // draft-blob (uploadet slettet/aldrig lagt), fejler copy → publish fejler
    // FØR current/-pointerne røres, så kunder aldrig ser en halv version.
    ...assets.map((a) =>
      copyObject(p.draftAsset(a.name), p.versionedAsset(nextVersion, a.name), {
        contentType: a.contentType,
        cacheControl: 'public, max-age=31536000, immutable',
      }),
    ),
    ...curated.map((f) =>
      putObject(p.versionedAsset(nextVersion, f.name), f.body, {
        contentType: 'font/woff2',
        cacheControl: 'public, max-age=31536000, immutable',
      }),
    ),
  ])

  // ─── Phase C-E — what the CDN reads, then the pointer, then forget the old ──
  await goLive(
    projectId,
    { id: promoted.id, number: nextVersion, tokens, json, css },
    { userId: access.userId, email: event.context.auth?.email ?? null },
  )

  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: 'config.published',
    targetType: 'project',
    targetId: projectId,
    targetLabel: access.project.name,
    after: {
      version: promoted.version,
      ...(promoted.acceptedWarnings ? { acceptedWarnings: promoted.acceptedWarnings.length } : {}),
    },
  })

  return {
    version: promoted.version,
    publishedAt: promoted.publishedAt,
    paths: { json: p.currentJson, css: p.currentCss },
  }
})
