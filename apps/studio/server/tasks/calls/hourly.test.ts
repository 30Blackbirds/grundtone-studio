import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it, vi } from 'vitest'

const deleteOldCallCounts = vi.fn()
const countCdnCalls = vi.fn()
vi.mock('~~/server/lib/cdn-counts', () => ({ countCdnCalls }))
vi.mock('~~/server/lib/call-counts', () => ({ deleteOldCallCounts, KEEP_MONTHS: 13 }))
vi.stubGlobal('defineTask', (task: unknown) => task)
const task = (await import('./hourly')).default as unknown as {
  meta: { name: string }
  run: () => Promise<unknown>
}

// Reads the text of the config: it cannot see whether Nitro runs the task.
it('has the name nuxt.config.ts schedules', () => {
  const config = readFileSync(resolve(process.cwd(), 'nuxt.config.ts'), 'utf8')
  expect(config).toContain(`['${task.meta.name}']`)
})

it('deletes what is too old and counts what the CDN answered', async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  const cdn = { hours: 1, readUntil: new Date('2026-12-31T12:00:00Z') }
  deleteOldCallCounts.mockResolvedValue(3)
  countCdnCalls.mockResolvedValue(cdn)
  await expect(task.run()).resolves.toEqual({ result: { deleted: 3, cdn } })
})

it('🔴 deletes what is too old also when the CDN does not answer, and fails loudly', async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  deleteOldCallCounts.mockClear()
  countCdnCalls.mockRejectedValue(new Error('Bunny answered 500'))
  await expect(task.run()).rejects.toThrow('Bunny answered 500')
  expect(deleteOldCallCounts).toHaveBeenCalledTimes(1)
})
