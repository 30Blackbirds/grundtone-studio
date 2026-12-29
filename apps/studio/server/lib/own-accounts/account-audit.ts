import { eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { auditLog, orgMember } from '../../db/schema'
import type { AuditAction } from '../../../utils/audit-actions'
import { auditRow } from '../audit'
import type { Tx } from './links'

/**
 * An account belongs to no organisation, so each one the person is in gets the
 * entry, or the ones given for a person who is not in them yet.
 */
export async function auditAccount(
  tx: Tx,
  event: H3Event | null,
  user: { id: string; email?: string },
  action: AuditAction,
  actor: { actorUserId?: string; actorEmail: string },
  organizationIds?: string[],
): Promise<void> {
  const ids = organizationIds ?? (await organizationsOf(tx, user.id))
  for (const organizationId of ids) {
    await tx.insert(auditLog).values(
      auditRow(event, {
        organizationId,
        action,
        targetType: 'member',
        targetId: user.id,
        targetLabel: user.email,
        ...actor,
      }),
    )
  }
}

async function organizationsOf(tx: Tx, userId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: orgMember.organizationId })
    .from(orgMember)
    .where(eq(orgMember.userId, userId))
  return rows.map((r) => r.id)
}
