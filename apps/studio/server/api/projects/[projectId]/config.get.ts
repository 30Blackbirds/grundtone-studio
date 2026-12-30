import { createError, defineEventHandler, getRouterParam } from 'h3'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '~~/server/db'
import { activeVersion, configVersion } from '~~/server/db/schema'
import { requireProjectAccess } from '~~/server/lib/project-access'
import { revisionOf } from '~~/server/lib/promote-draft'
import { DEFAULT_TOKENS } from '~~/server/lib/tokens'
import { asTheme } from '~~/server/lib/token-source'
import { describeTheme } from '~~/utils/theme-source'

defineRouteMeta({
  openAPI: {
    summary: 'Henter draft + aktiv config-version + default-tokens for token-editoren.',
    description:
      'Returnerer draft-config, den aktive config-version og default-tokens, som token-editoren har brug for. Hver version har de færdige `tokens` og det, folk har valgt: `seeds` (null på et brand fra før) og `overrides`. Kladdens `revision` kan sendes med til publish.',
    tags: ['Config'],
  },
})

function themeOf(row: typeof configVersion.$inferSelect) {
  const theme = asTheme(row)
  return { tokens: theme.tokens, ...describeTheme(theme) }
}

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  await requireProjectAccess(event, projectId)

  const [draft] = await db
    .select()
    .from(configVersion)
    .where(and(eq(configVersion.projectId, projectId), eq(configVersion.status, 'draft')))
    .orderBy(desc(configVersion.createdAt))
    .limit(1)

  const [activePtr] = await db
    .select()
    .from(activeVersion)
    .where(eq(activeVersion.projectId, projectId))

  const active = activePtr
    ? (
        await db.select().from(configVersion).where(eq(configVersion.id, activePtr.configVersionId))
      )[0]
    : null

  return {
    draft: draft
      ? {
          id: draft.id,
          version: draft.version,
          revision: revisionOf(draft),
          ...themeOf(draft),
        }
      : null,
    active: active
      ? {
          id: active.id,
          version: active.version,
          ...themeOf(active),
          publishedAt: active.publishedAt,
        }
      : null,
    defaults: DEFAULT_TOKENS,
  }
})
