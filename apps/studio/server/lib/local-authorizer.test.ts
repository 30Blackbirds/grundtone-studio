import { beforeEach, describe, expect, it, vi } from 'vitest'

// The rule matrix of the local authorizer, without a database. The real
// Postgres half is local-authorizer.pg.test.ts.

let dbImpl: () => Promise<unknown> = async () => []
const chain = () => {
  const c: Record<string, unknown> = {}
  for (const m of ['select', 'from', 'leftJoin', 'where']) c[m] = () => c
  c.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => dbImpl().then(res, rej)
  return c
}
vi.mock('../db', () => ({ db: { select: () => chain() } }))
vi.mock('./dev-auth-bypass', () => ({
  isDevBypassSubject: (_e: unknown, sub: string) => sub === 'dev-bypass',
}))

const { projectAllows, machineAllows, localAuthorizer } = await import('./local-authorizer')

const event = (sub: string | null) =>
  ({ context: { auth: sub ? { sub, tenant: 'org-1' } : undefined } }) as never
const P = '00000000-0000-4000-8000-000000000001'

describe('projectAllows: the highest role a person has on a brand', () => {
  const ROLES = [null, 'viewer', 'editor', 'owner'] as const
  const rank = (role: string | null) => ROLES.indexOf(role as never)
  const all = ROLES.flatMap((team) =>
    ROLES.slice(0, 3).flatMap((client) => ROLES.map((brand) => ({ team, client, brand }))),
  )

  it.each(all)('team $team, client $client, brand $brand', (g) => {
    const highest = Math.max(rank(g.team), rank(g.client), rank(g.brand))
    expect(projectAllows(g, 'can_view')).toBe(highest >= 1)
    expect(projectAllows(g, 'can_edit')).toBe(highest >= 2)
    expect(projectAllows(g, 'can_admin')).toBe(highest >= 3)
  })

  it.each(['admin', 'manager', 'member', 'billing', 'root'])(
    'the old name %s gives nothing',
    (r) => {
      expect(projectAllows({ team: r, client: r, brand: r }, 'can_view')).toBe(false)
    },
  )
})

describe('machineAllows', () => {
  it('a granted key can view and edit, and never admin', () => {
    expect(machineAllows(true, 'can_view')).toBe(true)
    expect(machineAllows(true, 'can_edit')).toBe(true)
    expect(machineAllows(true, 'can_admin')).toBe(false)
  })

  it('an ungranted key can do nothing', () => {
    expect(machineAllows(false, 'can_view')).toBe(false)
  })
})

describe('three outcomes, like pdp.ts', () => {
  beforeEach(() => {
    dbImpl = async () => []
  })

  it('no actor is denied, without asking the database', async () => {
    dbImpl = async () => {
      throw new Error('must not be called')
    }
    await expect(localAuthorizer.checkProject(event(null), P, 'can_view')).resolves.toBe('denied')
    await expect(localAuthorizer.checkOrg(event(null), 'org-1', 'owner')).resolves.toBe('denied')
  })

  // 🔴 An outage must read as `unavailable` (503), never as "no access" and
  // never as access.
  it('a database error is unavailable on every read', async () => {
    dbImpl = async () => {
      throw new Error('connection refused')
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(localAuthorizer.checkProject(event('u1'), P, 'can_view')).resolves.toBe(
      'unavailable',
    )
    await expect(localAuthorizer.checkOrg(event('u1'), 'org-1', 'owner')).resolves.toBe(
      'unavailable',
    )
    await expect(
      localAuthorizer.batchCheckProjects(event('u1'), [P, 'not-a-uuid'], 'can_view'),
    ).resolves.toEqual({ [P]: 'unavailable', 'not-a-uuid': 'unavailable' })
  })

  it('checkOrg is an exact relation: owner does not pass an editor check', async () => {
    dbImpl = async () => [{ role: 'owner' }]
    await expect(localAuthorizer.checkOrg(event('u1'), 'org-1', 'owner')).resolves.toBe('allowed')
    await expect(localAuthorizer.checkOrg(event('u1'), 'org-1', 'editor')).resolves.toBe('denied')
  })

  it('a machine key never holds an org role', async () => {
    dbImpl = async () => [{ role: 'owner' }]
    await expect(localAuthorizer.checkOrg(event('machine:k1'), 'org-1', 'owner')).resolves.toBe(
      'denied',
    )
  })

  it('a malformed project id is denied, not an outage', async () => {
    dbImpl = async () => {
      throw new Error('invalid input syntax for type uuid')
    }
    await expect(localAuthorizer.checkProject(event('u1'), 'nope', 'can_view')).resolves.toBe(
      'denied',
    )
  })

  it('the dev bypass subject is allowed, as in pdp.ts', async () => {
    await expect(localAuthorizer.checkProject(event('dev-bypass'), P, 'can_admin')).resolves.toBe(
      'allowed',
    )
  })
})
