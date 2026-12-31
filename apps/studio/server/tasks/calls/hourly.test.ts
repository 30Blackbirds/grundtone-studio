import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it, vi } from 'vitest'

const deleteOldCallCounts = vi.fn()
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

it('deletes what is too old, and says how much', async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  deleteOldCallCounts.mockResolvedValue(3)
  await expect(task.run()).resolves.toEqual({ result: { deleted: 3 } })
})
