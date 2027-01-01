import type { Sql } from 'postgres'
import { teamRoleFrom } from '../../utils/roles'

// What the change from five team roles to three does to each person, before it is made:
// migration 0034 runs when Studio starts. Raw queries, because the database is older than
// the schema in this code.

const GAINS: Record<string, string> = {
  manager: 'can also make and remove owners, and delete the team',
  admin: 'can also edit and publish every brand',
  billing: 'can also see every brand',
}
const LOSES: Record<string, string> = {
  billing: 'can no longer manage payment',
  'manager by sign-in': 'can no longer manage people or settings',
}

export interface RoleChange {
  organizationId: string
  userId: string
  from: string
  to: string
  gains: string | null
  loses: string | null
}

export interface RolesPreview {
  people: RoleChange[]
  /** The same change, for invitations nobody has answered. */
  invitations: number
  /** Admins of a single brand become its owners. */
  brandAdmins: number
  /** Teams nobody owns afterwards. */
  withoutOwner: string[]
}

export async function previewRoles(sql: Sql): Promise<RolesPreview> {
  const rows = await sql<
    { organization_id: string; user_id: string; role: string; by_sign_in: boolean }[]
  >`
    select organization_id, user_id, role, exists (
      select 1 from org_member_claim c
      where c.organization_id = org_member.organization_id and c.user_id = org_member.user_id
    ) as by_sign_in
    from org_member
    where role in ('manager', 'admin', 'member', 'billing')
    order by organization_id, role, user_id`
  const [counts] = await sql<{ invitations: number; brand_admins: number }[]>`
    select
      (select count(*)::int from org_invitation
        where role in ('manager', 'admin', 'member', 'billing')
          and accepted_at is null and revoked_at is null and expires_at > now()) as invitations,
      (select count(*)::int from project_member where role = 'admin') as brand_admins`
  const owned = await sql<{ organization_id: string }[]>`
    select distinct organization_id from org_member where role = 'owner'`
  const people = rows.map((r) => {
    // A company sign-in never makes an owner.
    const from = r.role === 'manager' && r.by_sign_in ? 'manager by sign-in' : r.role
    return {
      organizationId: r.organization_id,
      userId: r.user_id,
      from,
      to: from === r.role ? teamRoleFrom(r.role)! : 'editor',
      gains: GAINS[from] ?? null,
      loses: LOSES[from] ?? null,
    }
  })
  const withOwner = new Set([
    ...owned.map((o) => o.organization_id),
    ...people.filter((p) => p.to === 'owner').map((p) => p.organizationId),
  ])
  return {
    people,
    withoutOwner: [...new Set(people.map((p) => p.organizationId))].filter(
      (id) => !withOwner.has(id),
    ),
    invitations: counts!.invitations,
    brandAdmins: counts!.brand_admins,
  }
}
