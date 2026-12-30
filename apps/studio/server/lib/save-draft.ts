import { and, desc, eq, max } from 'drizzle-orm'
import { db } from '~~/server/db'
import { configVersion } from '~~/server/db/schema'
import { recordAuditEvent } from '~~/server/lib/audit'
import { dropIfLive } from '~~/server/lib/delete-draft'
import type { Tokens } from '~~/server/lib/tokens'
import { asTheme, loadTokenSource } from '~~/server/lib/token-source'
import {
  describeTheme,
  finishTheme,
  keepSource,
  type StoredTheme,
  type ThemeDraft,
} from '~~/utils/theme-source'
import { diffTokens } from '~~/utils/token-diff'

// The ONE way a draft is written (riff KH-1044 I3). Both the config editor and
// the DTCG import go through here, so "saved as draft" means the same thing and
// produces the same audit event whichever door it came in by. Extracted from
// config.post.ts when import needed the same path; duplicating it would have
// made a second definition of "draft" that drifts.

// Audit payload cap: a draft save can touch many tokens, and the audit row
// should say WHICH paths changed, never their values (riff m2axh5obv4ce5a0hr4hm2xvk).
const MAX_AUDITED_PATHS = 50

/** Where the draft came from. Absent for the ordinary editor save. */
export type DraftSource = 'dtcg-import'

export interface DraftAccess {
  organization: { id: string }
  project: { name: string }
  userId: string
}

/**
 * Upsert the project's draft and write the audit event. Nothing is published:
 * a draft is a draft whoever saved it. Brand colours with hand-set ones become
 * finished tokens here; finished tokens keep the brand colours the theme had.
 * `sameAsLive`: the theme is what is live already, so no draft is left.
 */
export async function saveDraft(
  event: Parameters<typeof recordAuditEvent>[0],
  access: DraftAccess,
  projectId: string,
  input: Tokens | ThemeDraft,
  options: { source?: DraftSource } = {},
) {
  const [existing] = await db
    .select()
    .from(configVersion)
    .where(and(eq(configVersion.projectId, projectId), eq(configVersion.status, 'draft')))
    .orderBy(desc(configVersion.createdAt))
    .limit(1)

  const previous = existing ? asTheme(existing) : await loadTokenSource(projectId, 'active')
  const theme = 'seeds' in input ? finishTheme(input) : keepSource(input, previous)

  // Published since it was read: then it is a version, which never changes, and
  // this becomes a new draft.
  const [updated] = existing
    ? await db
        .update(configVersion)
        .set({ tokensJson: theme.tokens, themeSource: theme.source })
        .where(and(eq(configVersion.id, existing.id), eq(configVersion.status, 'draft')))
        .returning()
    : []
  const row = updated ?? (await insertDraft(db, projectId, theme, access.userId))

  await recordDraftSaved(event, access, projectId, {
    version: row.version,
    created: !updated,
    previous: existing ? asTheme(existing) : null,
    next: theme,
    ...(options.source ? { source: options.source } : {}),
  })
  return { ...row, sameAsLive: await dropIfLive(row.id) }
}

/** What people chose. The colours made from it would fill the log with names nobody touched. */
function chosen(theme: StoredTheme): Record<string, unknown> {
  if (!theme.source) return theme.tokens
  const { seeds, overrides } = describeTheme(theme)
  return { ...theme.tokens, colors: overrides.light, dark: { colors: overrides.dark }, seeds }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Also used in the transaction that makes a brand, so the two are stored together. */
export async function insertDraft(
  conn: typeof db | Tx,
  projectId: string,
  theme: StoredTheme,
  userId: string,
) {
  const [{ value: maxVersion }] = await conn
    .select({ value: max(configVersion.version) })
    .from(configVersion)
    .where(eq(configVersion.projectId, projectId))

  const [created] = await conn
    .insert(configVersion)
    .values({
      projectId,
      version: (maxVersion ?? 0) + 1,
      tokensJson: theme.tokens,
      themeSource: theme.source,
      status: 'draft',
      publishedBy: userId,
    })
    .returning()
  return created!
}

/**
 * Written only after the draft row is stored, so a rejected save (400 invalid
 * tokens, 403 role) never produces an event. The actor comes from the request:
 * a user session or `machine:{keyId}` for the token CLI.
 */
export async function recordDraftSaved(
  event: Parameters<typeof recordAuditEvent>[0],
  access: DraftAccess,
  projectId: string,
  change: {
    version: number
    created: boolean
    previous: StoredTheme | null
    next: StoredTheme
    source?: DraftSource
  },
) {
  const paths = diffTokens(change.previous ? chosen(change.previous) : {}, chosen(change.next)).map(
    (c) => c.path,
  )
  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: 'config.draft_saved',
    targetType: 'project',
    targetId: projectId,
    targetLabel: access.project.name,
    after: {
      version: change.version,
      created: change.created,
      changedPathCount: paths.length,
      changedPaths: paths.slice(0, MAX_AUDITED_PATHS),
      ...(change.source ? { source: change.source } : {}),
    },
  })
}
