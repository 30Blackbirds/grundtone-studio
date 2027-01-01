import { desc, eq } from 'drizzle-orm'
import { db } from '~~/server/db'
import { activeVersion, configVersion } from '~~/server/db/schema'
import { resolveMachineActors } from '~~/server/lib/audit-actors'
import { keyLabel } from '~~/utils/app-key'
import { requireProjectAccess, seesTeam } from '~~/server/lib/project-access'

defineRouteMeta({
  openAPI: {
    summary: 'Lister versionshistorik + id på aktiv version.',
    description:
      "Returnerer projektets versionshistorik sammen med id'et på den aktuelt aktive version. Hver version har sin note, de farvepar der blev accepteret, og starten af nøglen, hvis en nøgle publicerede den.",
    tags: ['Versions'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  const access = await requireProjectAccess(event, projectId)

  const versions = await db
    .select({
      id: configVersion.id,
      version: configVersion.version,
      status: configVersion.status,
      publishedAt: configVersion.publishedAt,
      publishedBy: configVersion.publishedBy,
      publishedByEmail: configVersion.publishedByEmail,
      note: configVersion.note,
      acceptedWarnings: configVersion.acceptedWarnings,
      createdAt: configVersion.createdAt,
      // Full token payloads power the client-side version diff (R3b). Token
      // sets are small (~25 leaf values) and the caller already has viewer
      // access to every version's content via the config endpoint.
      tokensJson: configVersion.tokensJson,
    })
    .from(configVersion)
    .where(eq(configVersion.projectId, projectId))
    .orderBy(desc(configVersion.version))

  const [activePtr] = await db
    .select({ configVersionId: activeVersion.configVersionId })
    .from(activeVersion)
    .where(eq(activeVersion.projectId, projectId))

  const keys = await resolveMachineActors(
    access.organization.id,
    versions.map((v) => v.publishedBy),
  )

  const named = await seesTeam(event, access.organization.id)
  return {
    versions: versions.map((v) => {
      const key = keys.get(v.publishedBy ?? '')
      const shown = named || v.publishedBy === access.userId
      return {
        ...v,
        ...(!shown && { publishedBy: null, publishedByEmail: null }),
        publishedByKey: key ? keyLabel(key) : null,
      }
    }),
    activeVersionId: activePtr?.configVersionId ?? null,
  }
})
