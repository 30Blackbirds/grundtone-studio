import { createError, defineEventHandler, getRouterParam } from 'h3'
import { and, eq } from 'drizzle-orm'
import { db } from '~~/server/db'
import { project, projectInvitation, projectMember } from '~~/server/db/schema'
import { recordAuditEvent } from '~~/server/lib/audit'
import { grantProjectRole } from '~~/server/lib/authorizer'
import { holdPerson } from '~~/server/lib/hold-person'
import { assertInvitee } from '~~/server/lib/invitee'
import { ownsIdentity } from '~~/server/lib/oidc/config'
import { authorizerKind } from '~~/server/lib/runtime-flags'
import { highestRole, isRole, type Role } from '~~/utils/roles'

function asProjectRole(role: string): Role {
  return isRole(role) ? role : 'viewer'
}

defineRouteMeta({
  openAPI: {
    summary:
      "Accepterer en projekt-invitation: matcher JWT-email mod invitee, grant'er rolle i PDP og indsætter projektmedlem.",
    description:
      "Accepterer en projekt-invitation. Matcher den signed-in brugers JWT-email mod invitee, grant'er rollen i PDP og indsætter projektmedlemmet.",
    tags: ['Invitations'],
  },
})

export default defineEventHandler(async (event) => {
  const invitationId = getRouterParam(event, 'invitationId')
  if (!invitationId) throw createError({ statusCode: 400 })

  const actor = event.context.auth
  // Email is required to match against the invitee — reject tokens without it.
  if (!actor?.email) throw createError({ statusCode: 401, statusMessage: 'Sign in to accept' })

  const [invite] = await db
    .select()
    .from(projectInvitation)
    .where(eq(projectInvitation.id, invitationId))
  if (!invite) throw createError({ statusCode: 404, statusMessage: 'Invitation not found' })

  if (invite.status !== 'pending') {
    throw createError({ statusCode: 409, statusMessage: `Invitation is ${invite.status}` })
  }
  if (invite.expiresAt < new Date()) {
    throw createError({ statusCode: 410, statusMessage: 'Invitation expired' })
  }

  // The signed-in user's email (from the verified JWT) must match the invitee's
  // — otherwise anyone holding the invite link could redeem it for their own
  // account.
  await assertInvitee(actor, invite.email)

  const result = await db.transaction(async (tx) => {
    if (ownsIdentity() && !(await holdPerson(tx, actor.sub))) return null
    // Read again and held: being removed from the team ends the invitation too, and must
    // either come first or see the access this gives.
    const [open] = await tx
      .select({ status: projectInvitation.status })
      .from(projectInvitation)
      .where(eq(projectInvitation.id, invite.id))
      .for('update')
    if (open?.status !== 'pending') {
      throw createError({
        statusCode: 409,
        statusMessage: `Invitation is ${open?.status ?? 'gone'}`,
      })
    }
    const mine = and(
      eq(projectMember.projectId, invite.projectId),
      eq(projectMember.userId, actor.sub),
    )
    const [before] = await tx.select({ role: projectMember.role }).from(projectMember).where(mine)
    // An older invitation never takes a role away.
    const role = highestRole([asProjectRole(before?.role ?? ''), asProjectRole(invite.role)])!

    // The permissions service decides in its own mode, so it is told first: when it fails,
    // the invitation still waits and can be tried again.
    // With permissions in Studio the row below is the grant.
    if (authorizerKind(process.env.AUTHORIZER) === 'pdp')
      await grantProjectRole(event, invite.projectId, actor.sub, role)
    await tx
      .insert(projectMember)
      .values({
        projectId: invite.projectId,
        userId: actor.sub,
        memberEmail: actor.email,
        role,
        invitedBy: invite.invitedBy,
      })
      .onConflictDoUpdate({
        target: [projectMember.projectId, projectMember.userId],
        set: { role, memberEmail: actor.email },
      })
    await tx
      .update(projectInvitation)
      .set({ status: 'accepted' })
      .where(eq(projectInvitation.id, invite.id))

    return { projectId: invite.projectId, role }
  })

  if (!result) throw createError({ statusCode: 401, statusMessage: 'Sign in to accept' })

  // Audited only after the PDP grant and the membership write both succeeded
  // (riff mfhvuk8515gubxh30puab9ch). The invitation carries only the project id,
  // so the org the event belongs to is read from the project.
  const [proj] = await db
    .select({ organizationId: project.organizationId, name: project.name })
    .from(project)
    .where(eq(project.id, invite.projectId))
  if (proj) {
    await recordAuditEvent(event, {
      organizationId: proj.organizationId,
      action: 'project.member.added',
      targetType: 'project',
      targetId: invite.projectId,
      targetLabel: proj.name,
      after: { role: result.role, via: 'invitation', invitationId: invite.id },
    })
  }
  return result
})
