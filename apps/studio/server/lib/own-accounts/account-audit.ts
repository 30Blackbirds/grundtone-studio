import { eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { auditLog, orgMember } from '../../db/schema'
import { auditRow, type AuditAction } from '../audit'
import type { Tx } from './links'

/** An account belongs to no organisation, so each one the person is in gets the entry. */
export async function auditAccount(
  tx: Tx,
  event: H3Event | null,
  user: { id: string; email: string },
  action: AuditAction,
  actor: { actorUserId?: string; actorEmail: string },
): Promise<void> {
  const orgs = await tx
    .select({ id: orgMember.organizationId })
    .from(orgMember)
    .where(eq(orgMember.userId, user.id))
  for (const org of orgs) {
    await tx.insert(auditLog).values(
      auditRow(event, {
        organizationId: org.id,
        action,
        targetType: 'member',
        targetId: user.id,
        targetLabel: user.email,
        ...actor,
      }),
    )
  }
}
