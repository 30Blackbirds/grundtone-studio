import { getRequestHeader, getRequestIP, type H3Event } from 'h3'
import { db } from '../db'
import { auditLog } from '../db/schema'
import type { AuditAction } from '../../utils/audit-actions'
import { recordAuditWriteFailed } from './metrics'

export interface AuditEventInput {
  organizationId: string
  action: AuditAction
  targetType?: string
  targetId?: string
  // Denormalized label captured at write-time (project name, member email,
  // api-key prefix). Survives the target being renamed or deleted.
  targetLabel?: string
  before?: Record<string, unknown>
  after?: Record<string, unknown>
  // Override the actor when the call isn't tied to an H3 event (background
  // jobs, Better Auth hooks). Leave undefined to derive from the session.
  actorUserId?: string
  actorEmail?: string
  ipAddress?: string
  userAgent?: string
}

/** The audit_log row for an event, for callers that insert it in their own transaction. */
export function auditRow(
  event: H3Event | null,
  input: AuditEventInput,
): typeof auditLog.$inferInsert {
  let actorUserId = input.actorUserId ?? null
  let actorEmail = input.actorEmail ?? null
  let ipAddress = input.ipAddress ?? null
  let userAgent = input.userAgent ?? null

  if (event) {
    if (!actorUserId || !actorEmail) {
      // Identity now comes from the JWT-derived actor on event.context.auth,
      // populated by server/middleware/auth.ts. No DB/session round-trip.
      const actor = event.context.auth
      if (actor) {
        actorUserId ??= actor.sub
        actorEmail ??= actor.email ?? null
      }
    }
    ipAddress ??= getRequestIP(event, { xForwardedFor: true }) ?? null
    userAgent ??= getRequestHeader(event, 'user-agent') ?? null
  }

  return {
    organizationId: input.organizationId,
    actorUserId,
    actorEmail,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    targetLabel: input.targetLabel ?? null,
    before: input.before ?? null,
    after: input.after ?? null,
    ipAddress,
    userAgent,
  }
}

/**
 * Append a row to audit_log. Fire-and-forget — never throws; logs and swallows
 * any error so a failing audit write can't break the underlying mutation.
 *
 * Pass `event` so IP + user-agent + session-derived actor are captured
 * automatically. For Better Auth hooks (no event handle), pass the explicit
 * `actorUserId` / `actorEmail` fields instead.
 */
export async function recordAuditEvent(
  event: H3Event | null,
  input: AuditEventInput,
): Promise<void> {
  try {
    await db.insert(auditLog).values(auditRow(event, input))
  } catch (err) {
    // 🔴 STILL SWALLOWED, AND NOW COUNTED. Swallowing is deliberate: a failed
    // audit insert must not break the publish that caused it. But a failure
    // that only reaches console.error is a gap in the log that nobody learns
    // about, and "is the audit log complete?" then has no answer. The counter
    // makes the gap a number; whether a failed audit should instead FAIL the
    // request is a decision about 18 call sites, not something to change here.
    console.error('[audit] failed to record event', input.action, err)
    recordAuditWriteFailed(input.action)
  }
}
