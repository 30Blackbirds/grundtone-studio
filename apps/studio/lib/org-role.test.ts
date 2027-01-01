import { describe, it, expect } from 'vitest'
import {
  canCreateProjects,
  canManageBilling,
  canManageOrgMembers,
  findMemberForUser,
} from '~~/lib/org-role'

describe('findMemberForUser', () => {
  const members = [
    { userId: 'u1', role: 'owner' },
    { userId: 'u2', role: 'viewer' },
  ]

  it('returns the member matching the user id', () => {
    expect(findMemberForUser(members, 'u2')).toEqual({ userId: 'u2', role: 'viewer' })
  })

  it('returns null when the user is not a member', () => {
    expect(findMemberForUser(members, 'u3')).toBeNull()
  })

  it('returns null when members or userId are missing', () => {
    expect(findMemberForUser(undefined, 'u1')).toBeNull()
    expect(findMemberForUser(members, undefined)).toBeNull()
  })
})

describe('what a role in the team gives', () => {
  it.each([
    ['owner', true, true],
    ['editor', false, true],
    ['viewer', false, false],
    [null, false, false],
  ] as const)('%s', (role, runsTheTeam, makesBrands) => {
    expect(canManageOrgMembers(role)).toBe(runsTheTeam)
    expect(canManageBilling(role)).toBe(runsTheTeam)
    expect(canCreateProjects(role)).toBe(makesBrands)
  })
})
