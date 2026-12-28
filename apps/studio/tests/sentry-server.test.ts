import { afterAll, expect, it, vi } from 'vitest'
import { recordingSdk, signInAndFail } from './helpers/sentry-server'

// Measured on what the real SDK would send. The control is in
// sentry-server-control.test.ts: the SDK keeps its first settings for the whole
// process, so the two cannot share a file.
const sent = vi.hoisted(() => [] as string[])
vi.mock('@sentry/nuxt', async (original) => recordingSdk(await original(), sent))

afterAll(() => {
  vi.unstubAllEnvs()
})

it('an error and a trace reach Sentry, without what the person typed', async () => {
  const out = await signInAndFail(sent)
  expect(out).toContain('boom')
  expect(out).toContain('/sign-in')
  expect(out).not.toContain('typed-by-joan')
})
