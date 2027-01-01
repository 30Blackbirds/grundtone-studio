import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3 } from '~~/tests/helpers/endpoint-fixtures'

// What saying no does is measured in server/lib/reach.pg.test.ts.

vi.mock('h3', () => mockH3())
const op = vi.fn()
vi.mock('~~/server/lib/org-membership', () => ({
  declineInvitation: (...a: unknown[]) => op(...a),
}))

const decline = (await import('./decline.post')).default as unknown as (
  e: unknown,
) => Promise<unknown>
const event = (over: Parameters<typeof fakeEvent>[0] = {}) =>
  fakeEvent({
    headers: {
      origin: 'https://studio.test',
      host: 'studio.test',
      'x-forwarded-proto': 'https',
    },
    params: { invitationId: 'inv-1' },
    ...over,
  })

beforeEach(() => {
  op.mockReset()
  op.mockResolvedValue({ ok: true })
})

describe('POST /api/org-invitations/[invitationId]/decline', () => {
  it('hands the invitation on', async () => {
    await expect(decline(event())).resolves.toEqual({ ok: true })
    expect(op).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'inv-1')
  })

  it('🔴 does nothing for someone who is not signed in, or from another site', async () => {
    await expect(decline(event({ context: {} }))).rejects.toMatchObject({ statusCode: 401 })
    await expect(
      decline(event({ headers: { origin: 'https://evil.test', host: 'studio.test' } })),
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(op).not.toHaveBeenCalled()
  })
})
