import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG } from '~~/tests/helpers/endpoint-fixtures'

// Who may clear, how often, and the log. What is cleared: lib/clear-cdn.pg.test.ts.
vi.stubGlobal('defineRouteMeta', () => {})
vi.mock('h3', () => mockH3())
const audited = vi.fn()
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: (_event: unknown, entry: unknown) => audited(entry),
}))
const requireOrgRole = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireOrgRole: (...a: unknown[]) => requireOrgRole(...a),
}))
const hasCdn = vi.fn()
vi.mock('~~/server/lib/bunny', () => ({ hasCdn: () => hasCdn() }))
const clearTeamCdn = vi.fn()
vi.mock('~~/server/lib/clear-cdn', () => ({
  clearTeamCdn: (...a: unknown[]) => clearTeamCdn(...a),
}))

type Handler = (e: unknown) => Promise<unknown>
const { default: handler } = await import('./clear.post')
const event = (orgId: string, sub = 'user-1') =>
  fakeEvent({ params: { orgId }, context: { auth: { sub, tenant: ORG.id } } })
const clear = (orgId: string, sub?: string) => (handler as unknown as Handler)(event(orgId, sub))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z') })
  requireOrgRole.mockResolvedValue({})
  hasCdn.mockReturnValue(true)
  clearTeamCdn.mockResolvedValue({ keys: 3, cleared: true })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('POST /api/orgs/[orgId]/cdn/clear', () => {
  it('needs an owner, and a person', async () => {
    requireOrgRole.mockRejectedValue(Object.assign(new Error('no'), { statusCode: 403 }))
    await expect(clear('a')).rejects.toMatchObject({ statusCode: 403 })
    expect(requireOrgRole).toHaveBeenCalledWith(expect.anything(), 'a', 'owner')
    requireOrgRole.mockResolvedValue({})
    await expect(clear('a', 'machine:k1')).rejects.toMatchObject({ statusCode: 403 })
    expect(clearTeamCdn).not.toHaveBeenCalled()
  })

  it('clears the team and writes it in the log', async () => {
    await expect(clear('b')).resolves.toEqual({ clearedAt: '2026-12-31T12:00:00.000Z' })
    expect(clearTeamCdn).toHaveBeenCalledExactlyOnceWith('b')
    expect(audited).toHaveBeenCalledExactlyOnceWith({
      organizationId: 'b',
      action: 'cdn.cleared',
      after: { keys: 3 },
    })
  })

  it('once a minute for each team', async () => {
    await clear('c')
    vi.advanceTimersByTime(20_000)
    const again = event('c')
    await expect((handler as unknown as Handler)(again)).rejects.toMatchObject({ statusCode: 429 })
    expect(again.responseHeaders['retry-after']).toBe('40')
    await clear('d')
    vi.advanceTimersByTime(41_000)
    await clear('c')
    expect(clearTeamCdn).toHaveBeenCalledTimes(3)
  })

  it.each([
    ['says no', () => clearTeamCdn.mockResolvedValueOnce({ keys: 3, cleared: false }), 502],
    ['cannot be asked', () => clearTeamCdn.mockRejectedValueOnce(new Error('db')), undefined],
  ])(
    '🔴 can be tried again at once when the CDN %s, and logs nothing',
    async (name, fail, statusCode) => {
      fail()
      const failed = await clear(name).then(
        () => ({ statusCode: 200 }),
        (err: { statusCode?: number }) => err,
      )
      expect(failed.statusCode).toBe(statusCode)
      expect(audited).not.toHaveBeenCalled()
      await expect(clear(name)).resolves.toBeTruthy()
    },
  )

  it('answers 409 without a CDN', async () => {
    hasCdn.mockReturnValue(false)
    await expect(clear('e')).rejects.toMatchObject({ statusCode: 409 })
    expect(clearTeamCdn).not.toHaveBeenCalled()
  })
})
