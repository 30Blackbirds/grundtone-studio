import { and, eq } from 'drizzle-orm'
import { createError, type H3Event } from 'h3'
import { z } from 'zod'
import { KEY_NAME_MAX } from '~~/lib/limits'
import { db } from '~~/server/db'
import { apiKey } from '~~/server/db/schema'
import { requireProjectAccess, type ProjectAccess } from '~~/server/lib/project-access'
import { requirePerson } from '~~/server/lib/require-person'
import { APP_KINDS } from '~~/utils/app-kinds'
import { MAX_KEY_DOMAINS } from '~~/utils/key-domains'
import { showsDraft } from '~~/utils/app-key'

export const keyNameSchema = z.string().trim().min(1).max(KEY_NAME_MAX)
export const keyDomainsSchema = z.array(z.string().min(1).max(200)).max(MAX_KEY_DOMAINS)

export const appKindSchema = z.enum(APP_KINDS)

type KeyKind = Parameters<typeof showsDraft>[0]

export interface KeyAccess extends ProjectAccess {
  mayHandle: (key: KeyKind) => boolean
}

/**
 * Who may see, make, change and stop keys: an editor the test keys, which show
 * the draft they can already see, and an admin all of them. Never a key: a
 * secret key is an editor too, and could then make keys that outlive it.
 */
export async function requireKeyAccess(event: H3Event, projectId: string): Promise<KeyAccess> {
  requirePerson(event)
  const access = await requireProjectAccess(event, projectId, 'editor')
  return { ...access, mayHandle: (key) => access.role === 'admin' || showsDraft(key) }
}

export function assertMayHandle(access: KeyAccess, key: KeyKind): void {
  if (access.mayHandle(key)) return
  throw createError({
    statusCode: 403,
    statusMessage: 'Only an admin of the brand handles keys other than test keys',
    data: { code: 'admin_required' },
  })
}

/** A key of this brand that the caller may handle; 404 or 403 when there is none. */
export async function loadKey(access: KeyAccess, keyId: string) {
  const id = z.string().uuid().safeParse(keyId)
  const [key] = id.success
    ? await db
        .select()
        .from(apiKey)
        .where(and(eq(apiKey.id, id.data), eq(apiKey.projectId, access.project.id)))
    : []
  if (!key) throw createError({ statusCode: 404, statusMessage: 'API key not found' })
  assertMayHandle(access, key)
  return key
}

/** How a key is named in the activity list. Two keys may have the same name. */
export const auditKeyLabel = (key: { name: string | null; keyPrefix: string }, brand: string) =>
  `${key.name ? `${key.name}, ` : ''}${key.keyPrefix} (${brand})`
