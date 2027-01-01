import { createError, defineEventHandler, getRouterParam } from 'h3'
import { db } from '~~/server/db'
import { brandsOf, everyone, liveKeysOf } from '~~/server/lib/people'
import { orgRoleHelpers, requireOrgRole } from '~~/server/lib/project-access'
import { canGiveReach } from '~~/server/lib/reach'
import { requirePerson } from '~~/server/lib/require-person'

defineRouteMeta({
  openAPI: {
    summary: 'One person in a team: role, clients, and every brand with the role there and why.',
    description:
      'For an owner, and for the person. `liveKeys` are keys the person made that still work, for owners only: ' +
      'they stay when the person is removed. Brands of other teams are never listed.',
    tags: ['Org'],
  },
})

export default defineEventHandler(async (event) => {
  const orgId = getRouterParam(event, 'orgId')
  const userId = getRouterParam(event, 'userId')
  if (!orgId || !userId) {
    throw createError({ statusCode: 400, statusMessage: 'orgId and userId required' })
  }
  const actor = requirePerson(event)
  const { role } = await requireOrgRole(event, orgId, actor.sub === userId ? 'viewer' : 'owner')
  const person = (await everyone(db, event, orgId)).find((p) => p.userId === userId)
  if (!person) throw createError({ statusCode: 404, statusMessage: 'Person not found' })
  const owner = orgRoleHelpers.canManageOrgMembers(role)
  const [brands, liveKeys] = await Promise.all([
    brandsOf(db, orgId, person),
    owner ? liveKeysOf(db, orgId, userId) : [],
  ])
  return { ...person, brands, liveKeys, canGiveReach: canGiveReach() }
})
