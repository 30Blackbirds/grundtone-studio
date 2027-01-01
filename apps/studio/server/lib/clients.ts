import { and, count, eq, sql } from 'drizzle-orm'
import { createError, getRouterParam, type H3Event } from 'h3'
import { z } from 'zod'
import { CLIENT_NAME_MAX } from '~~/lib/limits'
import { db } from '~~/server/db'
import { auditLog, client, clientMember, project } from '~~/server/db/schema'
import { auditRow, recordAuditEvent, type AuditEventInput } from '~~/server/lib/audit'
import { taken } from '~~/server/lib/brand-name'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

// One way to write é, so the index sees two spellings of a name as the same.
export const clientName = z.string().trim().normalize('NFC').min(1).max(CLIENT_NAME_MAX)

/** One the team has, or a name. A name nobody has yet makes the client. */
export const clientChoice = z.union([
  z.strictObject({ id: z.uuid() }),
  z.strictObject({ name: clientName }),
])
export type ClientChoice = z.infer<typeof clientChoice>

export interface ChosenClient {
  id: string
  name: string
  created: boolean
}

/** The two ids of an address. An id of the wrong shape is a client nobody has. */
export function clientParams(event: H3Event) {
  const orgId = getRouterParam(event, 'orgId')
  if (!orgId) throw createError({ statusCode: 400, statusMessage: 'orgId required' })
  const clientId = z.uuid().safeParse(getRouterParam(event, 'clientId'))
  if (!clientId.success) throw gone()
  return { orgId, clientId: clientId.data }
}

const gone = () =>
  createError({
    statusCode: 404,
    statusMessage: 'Client not found',
    data: { code: 'client_gone' },
  })

/**
 * The client a brand gets. Held until the transaction ends, so nobody deletes it
 * before the brand is in it.
 */
export async function resolveClient(
  tx: Tx,
  organizationId: string,
  choice: ClientChoice,
): Promise<ChosenClient> {
  if ('name' in choice) {
    const [made] = await tx
      .insert(client)
      .values({ organizationId, name: choice.name })
      .onConflictDoNothing()
      .returning({ id: client.id, name: client.name })
    if (made) return { ...made, created: true }
  }
  const [found] = await tx
    .select({ id: client.id, name: client.name })
    .from(client)
    .where(
      and(
        eq(client.organizationId, organizationId),
        'id' in choice
          ? eq(client.id, choice.id)
          : sql`lower(${client.name}) = lower(${choice.name})`,
      ),
    )
    .for('share')
  if (!found) throw gone()
  return { ...found, created: false }
}

/** Only which client the brand is under. `undefined` when the brand is gone. */
export async function moveBrand(
  brand: { id: string; organizationId: string },
  choice: ClientChoice | null,
) {
  return db.transaction(async (tx) => {
    const [before] = await tx
      .select({ clientId: project.clientId })
      .from(project)
      .where(eq(project.id, brand.id))
      .for('update')
    if (!before) return undefined
    const [previous] = before.clientId
      ? await tx
          .select({ id: client.id, name: client.name })
          .from(client)
          .where(eq(client.id, before.clientId))
      : []
    const next = choice && (await resolveClient(tx, brand.organizationId, choice))
    await tx
      .update(project)
      .set({ clientId: next?.id ?? null, updatedAt: new Date() })
      .where(eq(project.id, brand.id))
    return { previous: previous ?? null, client: next }
  })
}

/** Answers the name from before too. The index decides whether the name is free. */
export async function renameClient(organizationId: string, id: string, name: string) {
  try {
    return await db.transaction(async (tx) => {
      const before = await hold(tx, organizationId, id)
      await tx.update(client).set({ name }).where(eq(client.id, id))
      return { id, name, previous: before.name }
    })
  } catch (err) {
    if ((err as { cause?: { code?: string } }).cause?.code !== '23505') throw err
    throw taken('client_name_taken', 'Another client has this name')
  }
}

export async function deleteClient(
  organizationId: string,
  id: string,
  by: Pick<AuditEventInput, 'actorUserId' | 'actorEmail'>,
) {
  return db.transaction(async (tx) => {
    const held = await hold(tx, organizationId, id)
    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(project)
      .where(eq(project.clientId, id))
    if (n > 0) throw taken('client_not_empty', 'The client still has brands')
    const given = await tx.delete(clientMember).where(eq(clientMember.clientId, id)).returning()
    for (const m of given) {
      await tx.insert(auditLog).values(
        auditRow(null, {
          ...by,
          organizationId,
          action: 'client.access_changed',
          targetType: 'client',
          targetId: id,
          targetLabel: held.name,
          before: { role: m.role, memberUserId: m.userId, memberEmail: m.memberEmail },
        }),
      )
    }
    await tx.delete(client).where(eq(client.id, id))
    return held
  })
}

async function hold(tx: Tx, organizationId: string, id: string) {
  const [row] = await tx
    .select({ id: client.id, name: client.name })
    .from(client)
    .where(and(eq(client.id, id), eq(client.organizationId, organizationId)))
    .for('update')
  if (!row) throw gone()
  return row
}

export async function recordClientCreated(
  event: H3Event,
  organizationId: string,
  made: ChosenClient | null,
) {
  if (!made?.created) return
  await recordAuditEvent(event, {
    organizationId,
    action: 'client.created',
    targetType: 'client',
    targetId: made.id,
    targetLabel: made.name,
  })
}
