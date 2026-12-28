import { afterAll, expect, it, vi } from 'vitest'
import { recordingSdk, signInAndFail } from './helpers/sentry-server'

// The control for sentry-server.test.ts: with the SDK's own defaults the same
// request does carry what the person typed, so that test can fail.
const sent = vi.hoisted(() => [] as string[])
vi.mock('@sentry/nuxt', async (original) =>
  recordingSdk(await original(), sent, { dataCollection: undefined }),
)

afterAll(() => {
  vi.unstubAllEnvs()
})

it('control: the SDK sends the request body unless told not to', async () => {
  const out = await signInAndFail(sent)
  expect(out).toContain('boom')
  expect(out).toContain('/sign-in')
  expect(out).toContain('typed-by-joan')
})
