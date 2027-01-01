import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3 } from '~~/tests/helpers/endpoint-fixtures'

// What an invitation shows is measured in server/lib/reach.pg.test.ts.

vi.mock('h3', () => mockH3())
vi.mock('~~/server/db', () => ({ db: {} }))
const preview = vi.fn()
vi.mock('~~/server/lib/local-orgs', () => ({
  previewInvitation: (...a: unknown[]) => preview(...a),
}))
const own = vi.fn()
vi.mock('~~/server/lib/oidc/config', () => ({ ownsIdentity: () => own() }))

const get = (await import('./index.get')).default as unknown as (e: unknown) => Promise<unknown>
const event = (invitationId = 'the-link') => fakeEvent({ params: { invitationId }, context: {} })

beforeEach(() => {
  preview.mockReset()
  own.mockReset().mockReturnValue(true)
})

describe('GET /api/org-invitations/[invitationId]', () => {
  it('shows what it is for to someone who is not signed in', async () => {
    preview.mockResolvedValue({ organizationName: 'The Runaways', role: 'editor' })
    await expect(get(event())).resolves.toEqual({
      organizationName: 'The Runaways',
      role: 'editor',
    })
    expect(preview).toHaveBeenCalledExactlyOnceWith({}, 'the-link')
  })

  it('is 404 for one that cannot be used, and with a separate sign-in service', async () => {
    preview.mockResolvedValue(null)
    await expect(get(event())).rejects.toMatchObject({ statusCode: 404 })
    preview.mockClear()
    own.mockReturnValue(false)
    await expect(get(event())).rejects.toMatchObject({ statusCode: 404 })
    expect(preview).not.toHaveBeenCalled()
  })
})
