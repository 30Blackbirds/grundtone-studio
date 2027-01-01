import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3 } from '~~/tests/helpers/endpoint-fixtures'

// Who may rename, and what is written, is measured in server/lib/local-orgs.pg.test.ts.

vi.mock('h3', () => mockH3())
const op = vi.fn()
vi.mock('~~/server/lib/org-membership', () => ({
  renameOrganization: (...a: unknown[]) => op(...a),
}))

const rename = (await import('./index.patch')).default as unknown as (
  e: unknown,
) => Promise<unknown>
const event = (over: Parameters<typeof fakeEvent>[0] = {}) =>
  fakeEvent({
    headers: { origin: 'https://studio.test', host: 'studio.test', 'x-forwarded-proto': 'https' },
    params: { orgId: 'org-1' },
    body: { name: '  The Runaways ' },
    ...over,
  })

beforeEach(() => {
  op.mockReset()
})

describe('PATCH /api/orgs/[orgId]', () => {
  it('hands on the name without the spaces around it', async () => {
    await rename(event())
    expect(op).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'org-1', 'The Runaways')
  })

  it.each([{ name: '   ' }, { name: 'x'.repeat(201) }, {}])('400 for %j', async (body) => {
    await expect(rename(event({ body }))).rejects.toMatchObject({ statusCode: 400 })
    expect(op).not.toHaveBeenCalled()
  })

  it('🔴 does nothing for someone who is not signed in, or from another site', async () => {
    await expect(rename(event({ context: {} }))).rejects.toMatchObject({ statusCode: 401 })
    await expect(
      rename(event({ headers: { origin: 'https://evil.test', host: 'studio.test' } })),
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(op).not.toHaveBeenCalled()
  })
})
