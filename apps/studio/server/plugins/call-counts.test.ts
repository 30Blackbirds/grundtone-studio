import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const saveCallCounts = vi.fn(async () => {})
vi.mock('~~/server/lib/call-counts', () => ({ saveCallCounts }))
vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
const plugin = (await import('./call-counts')).default as unknown as (nitro: object) => void

const hooks = new Map<string, () => Promise<void>>()
beforeEach(() => {
  vi.useFakeTimers()
  saveCallCounts.mockClear()
  plugin({ hooks: { hook: (name: string, run: () => Promise<void>) => hooks.set(name, run) } })
})
afterEach(() => {
  vi.useRealTimers()
})

it('saves the counted calls once a minute', () => {
  vi.advanceTimersByTime(59_000)
  expect(saveCallCounts).not.toHaveBeenCalled()
  vi.advanceTimersByTime(121_000)
  expect(saveCallCounts).toHaveBeenCalledTimes(3)
})

it('saves what is left when the server stops', async () => {
  await hooks.get('close')!()
  expect(saveCallCounts).toHaveBeenCalledTimes(1)
})
