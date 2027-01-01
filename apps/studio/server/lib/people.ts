import { and, asc, eq, gt, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { createError, type H3Event } from 'h3'
import type { Db } from '../db'
import {
  apiKey,
  appUser,
  auditLog,
  client,
  clientMember,
  project,
  projectMember,
} from '../db/schema'
import { atLeast, type GivenRole, type Role } from '../../utils/roles'
import { auditRow } from './audit'
import { grantProjectRole, revokeProjectRole } from './authorizer'
import { holdPerson } from './hold-person'
import { listInvitations, listMembers } from './local-orgs'
import { ownsIdentity } from './oidc/config'
import { lookupOrgById } from './org-lookup'
import { authorizerKind } from './runtime-flags'
import { brandReach, clientReach, isInTeam, lockTeam, type Reach } from './reach'

// Who is in a team and what each person can reach, for the People page.

export const PEOPLE_PAGE = 50

export interface Person {
  /** What the routes for a role in the team take. The sign-in service has its own ids for it. */
  memberId: string
  userId: string
  name: string | null
  email: string | null
  /** Null for someone with only chosen clients or brands. */
  role: Role | null
  fromCompany: boolean
  disabled: boolean
  joinedAt: string | null
  clients: Reach[]
  brands: Reach[]
}

type Member = Omit<Person, 'clients' | 'brands'>

interface ServiceMember {
  id: string
  userId: string
  role: Role
  createdAt?: string
  user?: { name?: string; email?: string }
}

async function members(db: Db, event: H3Event, orgId: string): Promise<Member[]> {
  const actor = event.context.auth!
  if (ownsIdentity()) {
    const rows = await listMembers(db, { id: actor.sub }, orgId)
    return rows.map((m) => ({ ...m, memberId: m.userId, joinedAt: m.joinedAt.toISOString() }))
  }
  const org = await lookupOrgById(event, orgId)
  return ((org?.members ?? []) as ServiceMember[]).map((m) => ({
    memberId: m.id,
    userId: m.userId,
    name: m.user?.name ?? null,
    email: m.user?.email ?? null,
    role: m.role,
    fromCompany: false,
    disabled: false,
    joinedAt: m.createdAt ?? null,
  }))
}

const plain = ({ id, name, role }: Reach): Reach => ({ id, name, role })

/** Everyone in the team: with a role in it, and with only some of its clients or brands. */
export async function everyone(db: Db, event: H3Event, orgId: string): Promise<Person[]> {
  const [team, clients, brands, disabled] = await Promise.all([
    members(db, event, orgId),
    clientReach(db, orgId),
    brandReach(db, orgId),
    db.select({ id: appUser.id }).from(appUser).where(isNotNull(appUser.disabledAt)),
  ])
  const off = new Set(disabled.map((d) => d.id))
  const people = new Map<string, Person>(
    team.map((m) => [m.userId, { ...m, clients: [], brands: [] }]),
  )
  for (const [kind, rows] of [
    ['clients', clients],
    ['brands', brands],
  ] as const) {
    for (const row of rows) {
      let person = people.get(row.userId)
      if (!person) {
        person = {
          memberId: row.userId,
          userId: row.userId,
          name: row.memberName,
          email: row.memberEmail,
          role: null,
          fromCompany: false,
          disabled: off.has(row.userId),
          joinedAt: row.createdAt.toISOString(),
          clients: [],
          brands: [],
        }
        people.set(row.userId, person)
      }
      person[kind].push(plain(row))
    }
  }
  const label = (p: Person) => (p.name || p.email || '').toLowerCase()
  return [...people.values()].sort((a, b) => label(a).localeCompare(label(b)))
}

export interface PeoplePage {
  people: Person[]
  /** How many match the search, over all pages. */
  total: number
  page: number
  pageSize: number
}

export function pageOf(all: Person[], search: string, page: number): PeoplePage {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const found = all.filter((p) => {
    const text = `${p.name ?? ''} ${p.email ?? ''}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
  const from = (page - 1) * PEOPLE_PAGE
  return {
    people: found.slice(from, from + PEOPLE_PAGE),
    total: found.length,
    page,
    pageSize: PEOPLE_PAGE,
  }
}

/** Waiting and expired invitations. The sign-in service's own are read by the page itself. */
export async function invitationsOf(db: Db, event: H3Event, orgId: string) {
  if (!ownsIdentity()) return null
  return listInvitations(db, { id: event.context.auth!.sub }, orgId)
}

// The note about it goes away by itself, so nothing has to be kept in the browser.
const RENAME_NOTE_DAYS = 30

/** Whether roles were renamed here lately, when five became three (migration 0034). */
export async function rolesWereRenamed(db: Db, orgId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.organizationId, orgId),
        eq(auditLog.action, 'member.role_changed'),
        sql`${auditLog.after} ->> 'reason' = 'three_roles'`,
        gt(auditLog.createdAt, new Date(Date.now() - RENAME_NOTE_DAYS * 86_400_000)),
      ),
    )
    .limit(1)
  return row !== undefined
}

export type Source = 'team' | 'client' | 'brand'

interface OnBrand {
  role: Role
  /** Where the role comes from; the brand itself when it gives the same as another. */
  source: Source
  /** What the person was given on this brand alone, also when another role is higher. */
  own: Role | null
}

export interface PersonBrand extends OnBrand {
  id: string
  name: string
  clientName: string | null
}

/** A person's role on a brand and where it comes from; null when they cannot open it. */
export function roleOn(
  person: Pick<Person, 'role' | 'clients' | 'brands'>,
  brand: { id: string; clientId: string | null },
): OnBrand | null {
  const own = person.brands.find((b) => b.id === brand.id)?.role ?? null
  let best: { role: Role; source: Source } | null = null
  for (const [source, role] of [
    ['brand', own],
    ['client', person.clients.find((c) => c.id === brand.clientId)?.role],
    ['team', person.role],
  ] as const) {
    if (role && (!best || !atLeast(best.role, role))) best = { role, source }
  }
  return best && { ...best, own }
}

/** Every brand in the team the person can open, with the role there and where it comes from. */
export async function brandsOf(db: Db, orgId: string, person: Person): Promise<PersonBrand[]> {
  const all = await db
    .select({
      id: project.id,
      name: project.name,
      clientId: project.clientId,
      clientName: client.name,
    })
    .from(project)
    .leftJoin(client, eq(client.id, project.clientId))
    .where(eq(project.organizationId, orgId))
    .orderBy(asc(sql`lower(${project.name})`))
  return all.flatMap(({ clientId, ...brand }) => {
    const on = roleOn(person, { id: brand.id, clientId })
    return on ? [{ ...brand, ...on }] : []
  })
}

/** Keys the person made that apps still use. They stay when the person goes. */
export function liveKeysOf(db: Db, orgId: string, userId: string) {
  return db
    .select({
      id: apiKey.id,
      name: apiKey.name,
      prefix: apiKey.keyPrefix,
      brandId: project.id,
      brandName: project.name,
      brandSlug: project.slug,
    })
    .from(apiKey)
    .leftJoin(project, eq(project.id, apiKey.projectId))
    .where(
      and(
        eq(apiKey.createdBy, userId),
        isNull(apiKey.revokedAt),
        ne(apiKey.environment, 'test'),
        sql`coalesce(${project.organizationId}, ${apiKey.organizationId}) = ${orgId}`,
      ),
    )
    .orderBy(asc(apiKey.createdAt))
}

function gone(): never {
  throw createError({ statusCode: 404, statusMessage: 'Person not found' })
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** The person, when the team has them and they can be given more; or 404. */
async function holdInTeam(tx: Tx, orgId: string, userId: string) {
  if (ownsIdentity() && !(await holdPerson(tx, userId))) gone()
  await lockTeam(tx, orgId)
  if (!(await isInTeam(tx, orgId, userId))) gone()
  const [known] = await tx
    .select({ name: appUser.name, email: appUser.email })
    .from(appUser)
    .where(eq(appUser.id, userId))
  return { memberName: known?.name ?? null, memberEmail: known?.email ?? null }
}

/** Gives a person in the team a client, changes the role there, or (null) takes it away. */
export async function setClientRole(
  db: Db,
  event: H3Event,
  input: { orgId: string; clientId: string; userId: string; role: GivenRole | null },
): Promise<void> {
  const { orgId, clientId, userId, role } = input
  await db.transaction(async (tx) => {
    // Taking away must work for a disabled person too.
    const who = role ? await holdInTeam(tx, orgId, userId) : await lockTeam(tx, orgId)
    const [target] = await tx
      .select({ name: client.name })
      .from(client)
      .where(and(eq(client.id, clientId), eq(client.organizationId, orgId)))
      .for('share')
    if (!target) throw createError({ statusCode: 404, statusMessage: 'Client not found' })
    const row = and(eq(clientMember.clientId, clientId), eq(clientMember.userId, userId))
    const [before] = await tx.select().from(clientMember).where(row)
    if ((before?.role ?? null) === role) return
    if (role && who) {
      const invitedBy = event.context.auth!.sub
      await tx
        .insert(clientMember)
        .values({ clientId, userId, role, invitedBy, ...who })
        .onConflictDoUpdate({ target: [clientMember.clientId, clientMember.userId], set: { role } })
    } else {
      await tx.delete(clientMember).where(row)
    }
    await tx.insert(auditLog).values(
      auditRow(event, {
        organizationId: orgId,
        action: 'client.access_changed',
        targetType: 'client',
        targetId: clientId,
        targetLabel: target.name,
        before: { role: before?.role ?? null },
        after: {
          role,
          memberUserId: userId,
          memberEmail: who?.memberEmail ?? before?.memberEmail ?? null,
        },
      }),
    )
  })
}

/** Gives a person in the team a brand, or changes the role on it, without a new invitation. */
export async function setBrandRole(
  db: Db,
  event: H3Event,
  input: { orgId: string; brand: { id: string; name: string }; userId: string; role: Role },
): Promise<void> {
  const { orgId, brand, userId, role } = input
  await db.transaction(async (tx) => {
    const who = ownsIdentity()
      ? await holdInTeam(tx, orgId, userId)
      : await serviceMember(event, tx, orgId, userId)
    const row = and(eq(projectMember.projectId, brand.id), eq(projectMember.userId, userId))
    const [before] = await tx.select().from(projectMember).where(row)
    if (before?.role === role) return
    await tx
      .insert(projectMember)
      .values({ projectId: brand.id, userId, role, invitedBy: event.context.auth!.sub, ...who })
      .onConflictDoUpdate({
        target: [projectMember.projectId, projectMember.userId],
        set: { role },
      })
    await tx.insert(auditLog).values(
      auditRow(event, {
        organizationId: orgId,
        action: before ? 'project.member.role_changed' : 'project.member.added',
        targetType: 'project',
        targetId: brand.id,
        targetLabel: brand.name,
        ...(before && { before: { role: before.role } }),
        after: { role, memberUserId: userId, memberEmail: who.memberEmail },
      }),
    )
    // Last: when the permissions service refuses, nothing here is kept.
    await syncService(event, brand.id, userId, before?.role as Role | undefined, role)
  })
}

async function serviceMember(event: H3Event, tx: Tx, orgId: string, userId: string) {
  const org = await lookupOrgById(event, orgId)
  const found = (org?.members as ServiceMember[] | undefined)?.find((m) => m.userId === userId)
  const [own] = found ? [] : await brandReach(tx, orgId, userId)
  if (!found && !own) gone()
  return {
    memberName: found?.user?.name ?? own?.memberName ?? null,
    memberEmail: found?.user?.email ?? own?.memberEmail ?? null,
  }
}

async function syncService(
  event: H3Event,
  brandId: string,
  userId: string,
  before: Role | undefined,
  role: Role,
): Promise<void> {
  // The row above is the whole truth with permissions in Studio.
  if (authorizerKind(process.env.AUTHORIZER) === 'local') return
  await grantProjectRole(event, brandId, userId, role)
  if (before) await revokeProjectRole(event, brandId, userId, before)
}
