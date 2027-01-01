import { atLeast, type Role } from '../utils/roles'

// What a team role gives besides brands, for the pages and the server alike.
// Brands are decided by the server (server/lib/local-authorizer.ts).

/** Resolve the current user's membership in a specific org (route slug), not the session active org. */
export function findMemberForUser<T extends { userId: string }>(
  members: readonly T[] | undefined,
  userId: string | undefined,
): T | null {
  if (!members || !userId) return null
  return members.find((m) => m.userId === userId) ?? null
}

/** People, keys for live apps, settings and the activity of the team. */
export const canManageOrgMembers = (role: Role | null): boolean => role === 'owner'
export const canManageBilling = (role: Role | null): boolean => role === 'owner'
export const canCreateProjects = (role: Role | null): boolean =>
  role !== null && atLeast(role, 'editor')
