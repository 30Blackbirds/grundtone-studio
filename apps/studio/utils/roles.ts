// The three roles, lowest first. A person has one in a team, and may have one for a
// client or for a brand. Who may do what with a brand is decided in
// server/lib/local-authorizer.ts and nowhere else.
export const ROLES = ['viewer', 'editor', 'owner'] as const
export type Role = (typeof ROLES)[number]

/** What a person may have for a client or as a company sign-in role: never owner. */
export const GIVEN_ROLES = ['viewer', 'editor'] as const
export type GivenRole = (typeof GIVEN_ROLES)[number]

export function isRole(value: unknown): value is Role {
  return (ROLES as readonly unknown[]).includes(value)
}

export function atLeast(role: Role, min: Role): boolean {
  return ROLES.indexOf(role) >= ROLES.indexOf(min)
}

export function highestRole(roles: readonly (Role | null | undefined)[]): Role | null {
  return roles.reduce<Role | null>(
    (best, role) => (role && (!best || atLeast(role, best)) ? role : best),
    null,
  )
}

// The names from before there were three roles. The separate sign-in service and the
// separate permissions service still use them, so they are translated where Studio talks
// to those two, and where an old setting is read.
const TEAM_ROLE_FROM: Record<string, Role> = {
  owner: 'owner',
  manager: 'owner',
  admin: 'editor',
  member: 'viewer',
  billing: 'viewer',
}

/** A team role by its old or its new name. The sign-in service may hold several, comma-separated. */
export function teamRoleFrom(raw: string | null | undefined): Role | null {
  const names = (raw ?? '').split(',').map((name) => name.trim())
  return highestRole(names.map((name) => (isRole(name) ? name : TEAM_ROLE_FROM[name])))
}

/** The name the sign-in service is given. It makes nobody owner this way, and a manager may do the same in Studio. */
export const SERVICE_TEAM_ROLE = { owner: 'manager', editor: 'admin', viewer: 'member' } as const

/** The names the permissions service may hold for one of the three. */
export const SERVICE_TEAM_RELATIONS = {
  owner: ['owner', 'manager'],
  editor: ['admin'],
  viewer: ['member', 'billing'],
} as const

export const SERVICE_BRAND_ROLE = { owner: 'admin', editor: 'editor', viewer: 'viewer' } as const
