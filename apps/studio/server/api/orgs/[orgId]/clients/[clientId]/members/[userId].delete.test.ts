import { expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG } from '~~/tests/helpers/endpoint-fixtures'

// The rest is in [userId].put.test.ts, for both.

vi.mock('h3', () => mockH3())
vi.mock('~~/server/db', () => ({ db: 'DB' }))
const setClientRole = vi.fn()
vi.mock('~~/server/lib/people', () => ({
  setClientRole: (...a: unknown[]) => setClientRole(...a),
}))
vi.mock('~~/server/lib/project-access', () => ({ requireOrgRole: async () => ({}) }))

const remove = (await import('./[userId].delete')).default as unknown as (
  e: unknown,
) => Promise<unknown>

it('takes the client away whatever the request says', async () => {
  const clientId = '00000000-0000-4000-8000-00000000000a'
  await expect(
    remove(
      fakeEvent({
        headers: {
          origin: 'https://studio.test',
          host: 'studio.test',
          'x-forwarded-proto': 'https',
        },
        params: { orgId: ORG.id, clientId, userId: 'u-2' },
        body: { role: 'editor' },
      }),
    ),
  ).resolves.toEqual({ ok: true })
  expect(setClientRole.mock.calls[0]![2]).toMatchObject({ role: null })
})
