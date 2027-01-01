import { createHash } from 'node:crypto'
import { inArray } from 'drizzle-orm'
import type { Sql } from 'postgres'
import { z } from 'zod'
import { teamRoleFrom } from '../../../utils/roles'
import type { Db } from '../../db'
import {
  appUser,
  auditLog,
  localAccount,
  localUser,
  organization,
  orgInvitation,
  orgMember,
} from '../../db/schema'
import { auditRow } from '../audit'
import type { Tx } from './links'

// Moves people, passwords, organisations and roles from a separate Better Auth service
// into Studio. Ids are kept, so everything that points at a person or an organisation
// (access to single brands, keys, versions, the activity log) still does.

/** Nothing was moved. The message names ids, never addresses. */
export class MoveAccountsError extends Error {}

const id = z.string().min(1)
const when = z.coerce.date()
const maybe = <T extends z.ZodTypeAny>(type: T) => type.nullish().transform((v) => v ?? null)

const oldUser = z.object({
  id,
  email: z.string().trim().toLowerCase().email(),
  emailVerified: maybe(z.boolean()).transform((v) => v === true),
  name: maybe(z.string()),
  image: maybe(z.string()),
  createdAt: when,
  banned: maybe(z.boolean()),
  banExpires: maybe(when),
})
const oldAccount = z.object({
  id,
  userId: id,
  providerId: z.string(),
  password: maybe(z.string()),
})
const oldOrganization = z.object({ id, name: z.string(), slug: z.string().min(1), createdAt: when })
const oldMember = z.object({ organizationId: id, userId: id, role: z.string(), createdAt: when })
const oldInvitation = z.object({
  id,
  organizationId: id,
  email: z.string().trim().toLowerCase(),
  role: maybe(z.string()),
  status: z.string(),
  expiresAt: when,
  inviterId: maybe(z.string()),
})

export interface OldAccounts {
  users: z.output<typeof oldUser>[]
  accounts: z.output<typeof oldAccount>[]
  organizations: z.output<typeof oldOrganization>[]
  members: z.output<typeof oldMember>[]
  invitations: z.output<typeof oldInvitation>[]
}

const camel = (name: string) => name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())

/**
 * Reads the service's database as it is at one moment, in a transaction that cannot
 * write. The service names its columns in either style, depending on how it is set up.
 */
export async function readOldAccounts(sql: Sql): Promise<OldAccounts> {
  return (await sql.begin('isolation level repeatable read read only', async (tx) => {
    const read = async <S extends z.ZodTypeAny>(table: string, schema: S) => {
      const [found] = await tx`select to_regclass(${`"${table}"`}) as name`
      if (!found?.name)
        throw new MoveAccountsError(
          `the old database has no table "${table}": is the address right?`,
        )
      const rows = await tx`select * from ${tx(table)}`
      return rows.map((row) => {
        const values = Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v]))
        const parsed = schema.safeParse(values)
        if (parsed.success) return parsed.data as z.output<S>
        const fields = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].join(', ')
        throw new MoveAccountsError(`"${table}" ${String(values.id)} cannot be read: ${fields}`)
      })
    }
    return {
      users: await read('user', oldUser),
      accounts: await read('account', oldAccount),
      organizations: await read('organization', oldOrganization),
      members: await read('member', oldMember),
      invitations: await read('invitation', oldInvitation),
    }
  })) as OldAccounts
}

export interface MoveReport {
  people: number
  passwords: number
  organizations: number
  members: number
  invitations: number
  /** In Studio already, from an earlier run. They are left as they are. */
  alreadyHere: { people: number; organizations: number }
  /** They have no password Studio can check: each needs a link to choose one. */
  needPassword: string[]
  /** Nobody in these can manage people: give each an owner. */
  withoutOwner: string[]
}

/** What the library writes: a salt and a scrypt hash, in hex. Another kind would never match. */
const PASSWORD_HASH = /^[0-9a-f]{32}:[0-9a-f]{128}$/

class DryRun extends Error {}

const ROWS_AT_A_TIME = 1000
function* portions<T>(rows: T[]) {
  for (let i = 0; i < rows.length; i += ROWS_AT_A_TIME) yield rows.slice(i, i + ROWS_AT_A_TIME)
}

/** All of it or nothing. A dry run does the same work and takes it back. */
export async function moveAccounts(
  db: Db,
  old: OldAccounts,
  { dryRun = false, now = new Date() }: { dryRun?: boolean; now?: Date } = {},
): Promise<MoveReport> {
  let report: MoveReport | undefined
  try {
    await db.transaction(async (tx) => {
      report = await move(tx, old, now)
      if (dryRun) throw new DryRun()
    })
  } catch (err) {
    if (!(err instanceof DryRun)) throw err
  }
  return report!
}

async function move(tx: Tx, old: OldAccounts, now: Date): Promise<MoveReport> {
  const here = {
    people: await tx.select({ id: appUser.id }).from(appUser),
    accounts: await tx.select({ id: localUser.id, email: localUser.email }).from(localUser),
    organizations: await tx
      .select({ id: organization.id, slug: organization.slug })
      .from(organization),
  }
  const withAccount = new Set(here.accounts.map((u) => u.id))
  const hereOrgs = new Set(here.organizations.map((o) => o.id))
  const users = old.users.filter((u) => !withAccount.has(u.id))
  const orgs = old.organizations.filter((o) => !hereOrgs.has(o.id))
  const orgIds = new Set(orgs.map((o) => o.id))
  const members = old.members
    .filter((m) => orgIds.has(m.organizationId))
    .map((m) => ({ ...m, role: teamRoleFrom(m.role) }))
  const invitations = old.invitations
    .filter((i) => orgIds.has(i.organizationId) && i.status === 'pending' && i.expiresAt > now)
    .map((i) => ({ ...i, role: teamRoleFrom(i.role ?? 'member') }))

  refuseConflicts({ users, orgs, members, invitations }, old, here)

  const passwords = old.accounts.flatMap((a) =>
    a.providerId === 'credential' && a.password && PASSWORD_HASH.test(a.password)
      ? [{ id: a.id, userId: a.userId, password: a.password }]
      : [],
  )
  const moving = new Set(users.map((u) => u.id))
  const movingPasswords = passwords.filter((p) => moving.has(p.userId))
  const hasPassword = new Set(movingPasswords.map((p) => p.userId))
  const disabled = new Set(
    users.filter((u) => u.banned && (!u.banExpires || u.banExpires > now)).map((u) => u.id),
  )

  for (const rows of portions(users)) {
    await tx.insert(appUser).values(
      rows.map((u) => ({
        id: u.id,
        email: u.email,
        emailVerified: u.emailVerified,
        name: u.name || u.email,
        createdAt: u.createdAt,
        disabledAt: disabled.has(u.id) ? now : null,
      })),
    )
    await tx.insert(localUser).values(
      rows.map((u) => ({
        id: u.id,
        email: u.email,
        emailVerified: u.emailVerified,
        name: u.name || u.email,
        image: u.image,
        createdAt: u.createdAt,
      })),
    )
  }
  for (const rows of portions(movingPasswords))
    await tx
      .insert(localAccount)
      .values(rows.map((p) => ({ ...p, accountId: p.userId, providerId: 'credential' })))

  for (const rows of portions(orgs)) {
    await tx.insert(organization).values(rows)
    // Studio's copy of the roles. The service decides who is a member until now.
    await tx.delete(orgMember).where(
      inArray(
        orgMember.organizationId,
        rows.map((o) => o.id),
      ),
    )
  }
  for (const rows of portions(members))
    await tx.insert(orgMember).values(rows.map((m) => ({ ...m, role: m.role! })))
  for (const rows of portions(invitations))
    await tx.insert(orgInvitation).values(
      rows.map((i) => ({
        organizationId: i.organizationId,
        email: i.email,
        role: i.role!,
        // The service's link holds the id of the invitation, so a link already sent works.
        tokenHash: createHash('sha256').update(i.id).digest('hex'),
        invitedBy: i.inviterId,
        expiresAt: i.expiresAt,
      })),
    )
  const count = (rows: { organizationId: string }[], org: string) =>
    rows.filter((r) => r.organizationId === org).length
  for (const rows of portions(orgs))
    await tx.insert(auditLog).values(
      rows.map((o) =>
        auditRow(null, {
          organizationId: o.id,
          action: 'accounts.moved',
          targetType: 'organization',
          targetId: o.id,
          targetLabel: o.name,
          actorEmail: 'operator',
          after: { people: count(members, o.id), invitations: count(invitations, o.id) },
        }),
      ),
    )

  const owned = new Set(
    members
      .filter((m) => m.role === 'owner' && !disabled.has(m.userId))
      .map((m) => m.organizationId),
  )
  return {
    people: users.length,
    passwords: movingPasswords.length,
    organizations: orgs.length,
    members: members.length,
    invitations: invitations.length,
    alreadyHere: {
      people: old.users.length - users.length,
      organizations: old.organizations.length - orgs.length,
    },
    needPassword: users
      .filter((u) => !hasPassword.has(u.id) && !disabled.has(u.id))
      .map((u) => u.id),
    withoutOwner: orgs.filter((o) => !owned.has(o.id)).map((o) => o.id),
  }
}

function refuseConflicts(
  moving: {
    users: OldAccounts['users']
    orgs: OldAccounts['organizations']
    members: { organizationId: string; userId: string; role: string | null }[]
    invitations: { id: string; role: string | null }[]
  },
  old: OldAccounts,
  here: {
    people: { id: string }[]
    accounts: { id: string; email: string }[]
    organizations: { id: string; slug: string }[]
  },
): void {
  const problems: string[] = []

  const known = new Set(here.people.map((p) => p.id))
  for (const u of moving.users)
    if (known.has(u.id)) problems.push(`person ${u.id} is in Studio with a company account`)

  const byEmail = new Map(here.accounts.map((u) => [u.email, u.id]))
  for (const u of moving.users) {
    const other = byEmail.get(u.email)
    if (other) problems.push(`people ${other} and ${u.id} have the same e-mail address`)
    else byEmail.set(u.email, u.id)
  }

  const bySlug = new Map(here.organizations.map((o) => [o.slug, o.id]))
  for (const o of moving.orgs) {
    const other = bySlug.get(o.slug)
    if (other) problems.push(`organisations ${other} and ${o.id} have the same short name`)
    else bySlug.set(o.slug, o.id)
  }

  const people = new Set(old.users.map((u) => u.id))
  for (const m of moving.members) {
    const member = `member ${m.userId} of organisation ${m.organizationId}`
    if (!people.has(m.userId)) problems.push(`${member} is not among the people`)
    if (!m.role) problems.push(`${member} has a role Studio does not know`)
  }
  for (const i of moving.invitations)
    if (!i.role) problems.push(`invitation ${i.id} has a role Studio does not know`)

  if (problems.length)
    throw new MoveAccountsError(`nothing was moved:\n${problems.map((p) => `- ${p}`).join('\n')}`)
}
