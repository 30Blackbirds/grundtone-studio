import { and, desc, eq } from 'drizzle-orm'
import { createError, defineEventHandler, getRouterParam } from 'h3'
import { db } from '~~/server/db'
import { projectInvitation } from '~~/server/db/schema'
import { everyone, roleOn } from '~~/server/lib/people'
import { orgRoleOf, requireProjectAccess } from '~~/server/lib/project-access'
import { requirePerson } from '~~/server/lib/require-person'

defineRouteMeta({
  openAPI: {
    summary: 'The people who can open a brand, with their role and where it comes from.',
    description:
      'For people with a role in the team, and for owners of the brand. An owner of the brand who is not in the ' +
      'team sees only those who got the brand or its client, not the team. Owners also get waiting invitations.',
    tags: ['Members'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })

  requirePerson(event)
  const { project, role } = await requireProjectAccess(event, projectId)
  const owner = role === 'owner'
  const inTeam = (await orgRoleOf(event, project.organizationId)) !== null
  if (!inTeam && !owner) {
    throw createError({ statusCode: 403, statusMessage: 'Only for people in the team' })
  }

  const people = (await everyone(db, event, project.organizationId)).flatMap((person) => {
    const on = roleOn(person, project)
    if (!on || (!inTeam && on.source === 'team')) return []
    const { userId, name, email, disabled } = person
    return [{ userId, name, email, disabled, ...on }]
  })
  const pending = owner
    ? await db
        .select({
          id: projectInvitation.id,
          email: projectInvitation.email,
          role: projectInvitation.role,
          createdAt: projectInvitation.createdAt,
          expiresAt: projectInvitation.expiresAt,
        })
        .from(projectInvitation)
        .where(
          and(eq(projectInvitation.projectId, projectId), eq(projectInvitation.status, 'pending')),
        )
        .orderBy(desc(projectInvitation.createdAt))
    : []
  return { people, pending }
})
