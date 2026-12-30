import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fakeEvent, mockH3, PROJECT, ORG, type FakeEvent } from '~~/tests/helpers/endpoint-fixtures'

// First cells for this endpoint — it had none (869fbuf68). The audit event was
// therefore unproven: removing the recordAuditEvent call shipped green, which
// is exactly what a mutation demonstrated on publish.post.

const h3 = mockH3()
vi.stubGlobal('defineEventHandler', h3.defineEventHandler)
vi.stubGlobal('getRouterParam', h3.getRouterParam)
vi.stubGlobal('createError', h3.createError)
vi.stubGlobal('defineRouteMeta', () => {})
vi.mock('h3', () => mockH3())

const wheres: unknown[] = []
vi.mock('drizzle-orm', () => ({
  and: (...parts: unknown[]) => ({ op: 'and', parts }),
  eq: (col: unknown, val: unknown) => ({ op: 'eq', col, val }),
}))

const KEY_ID = '00000000-0000-4000-8000-0000000000b1'
let storedKey: Record<string, unknown> | null = null
vi.mock('~~/server/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (w: unknown) => {
          wheres.push(w)
          return Promise.resolve(storedKey ? [storedKey] : [])
        },
      }),
    }),
    update: () => ({
      set: () => ({
        where: (w: unknown) => {
          wheres.push(w)
          return {
            returning: () => {
              const { keyHash: _secret, ...rest } = storedKey!
              return Promise.resolve([{ ...rest, revokedAt: new Date() }])
            },
          }
        },
      }),
    }),
  },
}))
vi.mock('~~/server/db/schema', () => ({
  apiKey: {
    id: 'id',
    projectId: 'projectId',
    keyPrefix: 'keyPrefix',
    keyHash: 'keyHash',
    keyType: 'keyType',
    revokedAt: 'revokedAt',
  },
}))

const revokeMachineProjectRole = vi.fn()
vi.mock('~~/server/lib/pdp', () => ({
  revokeMachineProjectRole: (...a: unknown[]) => revokeMachineProjectRole(...a),
}))

const requireProjectAccess = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: (...a: unknown[]) => requireProjectAccess(...a),
}))

const cleared: unknown[] = []
vi.mock('~~/server/lib/served', () => ({
  clearKey: (...a: unknown[]) => cleared.push(a),
}))

const auditEvents: Array<{ action: string; payload: Record<string, unknown> }> = []
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: (_e: unknown, payload: { action: string }) => {
    auditEvents.push({ action: payload.action, payload })
    return Promise.resolve()
  },
}))

const handler = (await import('./[keyId].delete')).default as unknown as (
  e: unknown,
) => Promise<Record<string, unknown>>

const revoke = (keyId = KEY_ID, context?: FakeEvent['context']) =>
  handler(fakeEvent({ params: { projectId: PROJECT.id, keyId }, ...(context ? { context } : {}) }))

const as = (role: string) =>
  requireProjectAccess.mockResolvedValue({
    project: PROJECT,
    organization: ORG,
    role,
    userId: 'user-1',
  })

/** Every leaf `eq` the update was narrowed with, flattened. */
function narrowedOn(): string[] {
  const out: string[] = []
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return
    const o = n as Record<string, unknown>
    if (o.op === 'and') (o.parts as unknown[]).forEach(walk)
    else if (o.op === 'eq') out.push(`${String(o.col)}=${String(o.val)}`)
  }
  wheres.forEach(walk)
  return out
}

beforeEach(() => {
  wheres.length = 0
  cleared.length = 0
  auditEvents.length = 0
  storedKey = {
    id: KEY_ID,
    name: null,
    keyPrefix: 'pk_live',
    keyHash: 'hash-1',
    keyType: 'publishable',
    environment: 'live',
    revokedAt: null,
  }
  revokeMachineProjectRole.mockReset()
  revokeMachineProjectRole.mockResolvedValue(undefined)
  requireProjectAccess.mockReset()
  as('admin')
})

describe('revoking an API key', () => {
  it('an editor stops test keys for apps, and no others', async () => {
    as('editor')
    for (const kind of [
      { environment: 'live', keyType: 'publishable' },
      { environment: 'test', keyType: 'secret' },
    ]) {
      storedKey = { ...storedKey, ...kind }
      await expect(revoke()).rejects.toMatchObject({ statusCode: 403 })
    }
    expect(auditEvents).toEqual([])
    storedKey = { ...storedKey, environment: 'test', keyType: 'publishable' }
    await revoke()
    expect(auditEvents).toHaveLength(1)
    // Asserted on the argument too: viewers must be stopped by the gate itself.
    expect(requireProjectAccess).toHaveBeenCalledWith(expect.anything(), PROJECT.id, 'editor')
  })

  it('🔴 a key cannot stop keys', async () => {
    const machine = { auth: { sub: 'machine:k-1', tenant: ORG.id } }
    await expect(revoke(KEY_ID, machine)).rejects.toMatchObject({ statusCode: 403 })
    expect(auditEvents).toEqual([])
  })

  it('404s on an id that is not one, without asking the database', async () => {
    await expect(revoke('k-1')).rejects.toMatchObject({ statusCode: 404 })
    expect(wheres).toEqual([])
  })

  it('🔴 writes the audit event, with the key id and a readable label', async () => {
    // The whole reason this file exists. Before it, nothing measured this.
    await revoke()
    expect(auditEvents).toHaveLength(1)
    expect(auditEvents[0]).toMatchObject({
      action: 'api_key.revoked',
      payload: { targetType: 'api_key', targetId: KEY_ID, organizationId: ORG.id },
    })
    expect(auditEvents[0]!.payload.targetLabel).toContain('pk_live')
  })

  it('looks the key up on BOTH the key id and the project id', async () => {
    // The tenant boundary. Without the projectId leg, a project admin could
    // revoke another project's key by id — and the 404 below would never fire.
    await revoke()
    expect(narrowedOn()).toEqual(
      expect.arrayContaining([`id=${KEY_ID}`, `projectId=${PROJECT.id}`]),
    )
  })

  it('clears what is remembered for the key, and never answers with its hash', async () => {
    expect(await revoke()).not.toHaveProperty('keyHash')
    expect(cleared).toHaveLength(1)
    expect(cleared[0]).toMatchObject([PROJECT.id, { keyHash: 'hash-1', keyPrefix: 'pk_live' }])
  })

  it('404s when the key is not in this project, and writes NO audit event', async () => {
    storedKey = null
    await expect(revoke()).rejects.toMatchObject({ statusCode: 404 })
    expect(auditEvents).toEqual([])
    expect(cleared).toEqual([])
  })
})

describe('🔴 the PDP tuple is deleted only for a SECRET key', () => {
  // A `sk_` key's authority IS a PDP machine tuple, so a soft-revoke alone
  // would leave it standing in the source of truth. A `pk_` has no tuple, and
  // calling revoke for one would ask the PDP to delete something that was never
  // granted. The pair is what makes either cell mean anything.
  it('deletes it for sk_', async () => {
    storedKey = { ...storedKey, keyPrefix: 'sk_live', keyType: 'secret' }
    await revoke()
    expect(revokeMachineProjectRole).toHaveBeenCalledWith(
      expect.anything(),
      PROJECT.id,
      KEY_ID,
      'editor',
    )
  })

  it('does NOT for pk_ (negative control)', async () => {
    await revoke() // the default row is publishable
    expect(revokeMachineProjectRole).not.toHaveBeenCalled()
  })
})

describe('🔴 RECORDED, not cured: a PDP failure leaves a revoke with no audit trail', () => {
  it('propagates the error after the row is already soft-revoked', async () => {
    // `revokeMachineProjectRole` does not catch — it awaits client.revokeRole()
    // and lets it throw (server/lib/pdp.ts:352). It runs AFTER the UPDATE and
    // BEFORE the audit, so a PDP outage leaves: the key revoked in the database,
    // the tuple standing, and NO record that any of it happened.
    //
    // 🔴 THE SEVERITY IS LOWER THAN IT LOOKS, AND SAYING SO IS PART OF THE
    // FINDING. Both consumers of a key filter on isNull(revokedAt) — the CDN
    // route and provisioning-auth — so the key cannot authenticate afterwards.
    // The stale tuple is therefore unreachable: a dangling grant, not a live
    // privilege. The real residue is the missing audit row.
    //
    // Compare orgs/[orgId]/projects.post.ts, which rolls the row back when its
    // PDP write fails. That is the shape this endpoint does not have. Fixing it
    // changes behaviour on a pre-existing endpoint, so it is written down here
    // rather than changed under a task that asked for test files.
    storedKey = { ...storedKey, keyPrefix: 'sk_live', keyType: 'secret' }
    revokeMachineProjectRole.mockRejectedValue(new Error('pdp down'))
    await expect(revoke()).rejects.toThrow('pdp down')
    expect(auditEvents).toEqual([])
  })
})
