import { and, eq, inArray, isNull } from 'drizzle-orm'
import {
  activeVersion,
  apiKey,
  auditLog,
  brandCleanup,
  configVersion,
  fontLicenceAttestation,
  project,
  projectMember,
} from '~~/server/db/schema'
import { notifyBrandCountChanged } from '~~/server/lib/brand-hooks'
import { withBrandLock } from '~~/server/lib/brand-lock'
import { cleanUpBrand } from '~~/server/lib/clean-up-brand'
import type { ProjectLink } from '~~/server/lib/project-link'
import { forgetBrand } from '~~/server/lib/served'
import { SERVICE_BRAND_ROLE, type Role } from '~~/utils/roles'

/**
 * Deletes a brand. All of it in the database in one step, so it is never half
 * gone: the keys stop with it. The files, the CDN and the permissions service
 * cannot be part of that step; what to remove there is stored in it instead, and
 * is tried until it is done. `undefined` when somebody else deleted it first.
 * `maker`: for a brand that was never finished, so the activity does not know it.
 */
export async function deleteBrand(brand: { id: string; organizationId: string }, maker?: string) {
  const { id, organizationId } = brand
  const gone = await withBrandLock(id, async (tx) => {
    // Nobody can add a key or a version to it from here.
    const [found] = await tx
      .select({ id: project.id })
      .from(project)
      .where(eq(project.id, id))
      .for('update')
    if (!found) return undefined

    const keys = await tx
      .select({
        id: apiKey.id,
        keyHash: apiKey.keyHash,
        keyPrefix: apiKey.keyPrefix,
        keyType: apiKey.keyType,
        revokedAt: apiKey.revokedAt,
      })
      .from(apiKey)
      .where(eq(apiKey.projectId, id))
    const members = await tx
      .select({ id: projectMember.userId, role: projectMember.role })
      .from(projectMember)
      .where(eq(projectMember.projectId, id))
    // The maker has a role in the permissions service, but not always a member here.
    const [made] = await tx
      .select({ by: auditLog.actorUserId })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.targetId, id),
          inArray(auditLog.action, ['project.created', 'project.copied']),
        ),
      )
    const madeBy = maker ?? made?.by
    const versions = await tx.$count(
      configVersion,
      and(eq(configVersion.projectId, id), eq(configVersion.status, 'published')),
    )

    const wasLive = await tx
      .delete(activeVersion)
      .where(eq(activeVersion.projectId, id))
      .returning({ id: activeVersion.projectId })
    await tx.delete(project).where(eq(project.id, id))
    // The confirmations stay; their time starts when the files stop being served.
    await tx
      .update(fontLicenceAttestation)
      .set({ servingEndedAt: new Date() })
      .where(
        and(
          eq(fontLicenceAttestation.projectId, id),
          isNull(fontLicenceAttestation.servingEndedAt),
        ),
      )

    const running = keys.filter((k) => !k.revokedAt)
    const links: ProjectLink[] = [
      ...members.map((m) => ({
        kind: 'user' as const,
        id: m.id,
        role: SERVICE_BRAND_ROLE[m.role as Role],
      })),
      ...running
        .filter((k) => k.keyType === 'secret')
        .map((k) => ({ kind: 'machine' as const, id: k.id, role: 'editor' as const })),
      { kind: 'org', id: organizationId },
    ]
    // Brands from before the three roles made their maker an admin.
    if (madeBy) {
      for (const role of ['editor', 'admin'] as const) {
        if (!links.some((l) => l.kind === 'user' && l.id === madeBy && l.role === role)) {
          links.push({ kind: 'user', id: madeBy, role })
        }
      }
    }
    await tx
      .insert(brandCleanup)
      .values({ projectId: id, keyPrefixes: running.map((k) => k.keyPrefix), links })

    return {
      keyHashes: keys.map((k) => k.keyHash),
      keys: running.length,
      versions,
      wasLive: wasLive.length > 0,
    }
  })
  if (!gone) return undefined

  forgetBrand(id, gone.keyHashes)
  if (gone.wasLive) notifyBrandCountChanged(organizationId)
  // Not waited for: the brand is gone, and what fails here is tried again.
  void cleanUpBrand(id)
  return { keys: gone.keys, versions: gone.versions }
}
