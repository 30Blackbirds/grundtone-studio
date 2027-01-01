import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import { db } from '~~/server/db'
import { activeVersion, apiKey, client, configVersion, project } from '~~/server/db/schema'
import { FONT_SLOTS } from '@grundtone-studio/brand-fonts'
import { getStudioEntitlements } from './entitlements'
import type { Tokens } from './tokens'

// What a team has made in Studio, next to what its apps fetch (usage.ts).

export interface TeamUse {
  clients: number
  liveBrands: number
  /** How many brands may be live; null without a limit. */
  liveBrandLimit: number | null
  /** Keys that work. */
  keys: number
  people: number
  /** Font files the team has uploaded, in the live versions and in drafts. */
  fontFiles: number
  versions: number
}

export async function readTeamUse(organizationId: string, people: number): Promise<TeamUse> {
  const brands = db
    .select({ id: project.id })
    .from(project)
    .where(eq(project.organizationId, organizationId))
  const [clients, liveBrands, keys, versions, themes, plan] = await Promise.all([
    db.$count(client, eq(client.organizationId, organizationId)),
    db.$count(activeVersion, inArray(activeVersion.projectId, brands)),
    db.$count(
      apiKey,
      and(
        isNull(apiKey.revokedAt),
        or(inArray(apiKey.projectId, brands), eq(apiKey.organizationId, organizationId)),
      ),
    ),
    db.$count(
      configVersion,
      and(inArray(configVersion.projectId, brands), ne(configVersion.status, 'draft')),
    ),
    db
      .select({ brandId: configVersion.projectId, tokens: configVersion.tokensJson })
      .from(configVersion)
      .leftJoin(activeVersion, eq(activeVersion.configVersionId, configVersion.id))
      .where(
        and(
          inArray(configVersion.projectId, brands),
          or(
            eq(configVersion.status, 'draft'),
            eq(activeVersion.configVersionId, configVersion.id),
          ),
        ),
      ),
    getStudioEntitlements(organizationId),
  ])
  return {
    clients,
    liveBrands,
    liveBrandLimit: plan?.limits['studio.brands'] ?? null,
    keys,
    people,
    fontFiles: countFontFiles(themes as { brandId: string; tokens: Tokens }[]),
    versions,
  }
}

/** A file used by both the live version and the draft of a brand is one file. */
export function countFontFiles(themes: { brandId: string; tokens: Tokens }[]): number {
  const files = new Set<string>()
  for (const { brandId, tokens } of themes) {
    for (const name of FONT_SLOTS) {
      const slot = tokens.typography?.slots?.[name]
      if (slot?.source !== 'custom') continue
      for (const file of Object.values(slot.files)) files.add(`${brandId}/${file}`)
    }
  }
  return files.size
}
