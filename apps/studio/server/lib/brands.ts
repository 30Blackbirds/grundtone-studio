import { contrastWarnings } from '~~/utils/contrast-pairs'
import type { Tokens } from './tokens'

// Shapes the answer of GET /api/brands. Apart from the endpoint, so the states
// of a brand can be tested without a database.

export interface BrandSummary {
  id: string
  slug: string
  name: string
  /** The main colour: of the live version, else of the draft. */
  color: string | null
  live: { version: number; publishedAt: string | null } | null
  hasDraft: boolean
  /** Colour pairs that are hard to read, in the draft if there is one. */
  warnings: number
  canEdit: boolean
}

export interface BrandActivity {
  id: string
  action: string
  actorEmail: string | null
  targetLabel: string | null
  /** The brand it is about, while that brand exists. */
  brandSlug: string | null
  createdAt: string
}

export interface BrandsPayload {
  canCreate: boolean
  brands: BrandSummary[]
  activity: BrandActivity[]
}

interface VersionRow {
  projectId: string
  version: number
  publishedAt: Date | string | null
  tokensJson: Record<string, unknown>
}

interface ActivityRow {
  id: string
  action: string
  actorEmail: string | null
  targetType: string | null
  targetId: string | null
  targetLabel: string | null
  createdAt: Date | string
}

const iso = (d: Date | string) => (typeof d === 'string' ? d : d.toISOString())

export function assembleBrands(input: {
  canCreate: boolean
  projects: { id: string; slug: string; name: string }[]
  live: VersionRow[]
  drafts: Pick<VersionRow, 'projectId' | 'tokensJson'>[]
  editable: Set<string>
  activity: ActivityRow[]
}): BrandsPayload {
  const liveOf = new Map(input.live.map((r) => [r.projectId, r]))
  const draftOf = new Map(input.drafts.map((r) => [r.projectId, r]))
  const slugOf = new Map(input.projects.map((p) => [p.id, p.slug]))

  return {
    canCreate: input.canCreate,
    brands: input.projects
      .map((p) => {
        const live = liveOf.get(p.id)
        const draft = draftOf.get(p.id)
        const shown = (live ?? draft)?.tokensJson as Tokens | undefined
        const current = (draft ?? live)?.tokensJson as Tokens | undefined
        return {
          id: p.id,
          slug: p.slug,
          name: p.name,
          color: shown?.colors?.primary ?? null,
          live: live
            ? {
                version: live.version,
                publishedAt: live.publishedAt ? iso(live.publishedAt) : null,
              }
            : null,
          hasDraft: Boolean(draft),
          warnings: current ? contrastWarnings(current) : 0,
          canEdit: input.editable.has(p.id),
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'da')),
    activity: input.activity.map((r) => ({
      id: r.id,
      action: r.action,
      actorEmail: r.actorEmail,
      targetLabel: r.targetLabel,
      brandSlug: r.targetType === 'project' && r.targetId ? (slugOf.get(r.targetId) ?? null) : null,
      createdAt: iso(r.createdAt),
    })),
  }
}
