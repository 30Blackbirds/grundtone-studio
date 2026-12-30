import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'

// Real Postgres: a mock cannot see whether the lock is taken.
const { withBrandLock } = await import('./brand-lock')

const tick = () => new Promise((r) => setTimeout(r, 60))
const run = (log: string[], id: string, name: string) =>
  withBrandLock(id, async () => {
    log.push(`${name} in`)
    await tick()
    log.push(`${name} out`)
  })

describe.skipIf(!process.env.DATABASE_URL)('one change of the live version at a time', () => {
  it('lets the second wait until the first is done', async () => {
    const log: string[] = []
    const id = randomUUID()
    await Promise.all([run(log, id, 'a'), run(log, id, 'b')])
    expect([
      ['a in', 'a out', 'b in', 'b out'],
      ['b in', 'b out', 'a in', 'a out'],
    ]).toContainEqual(log)
  })

  it('does not make another brand wait, and lets go after a failure', async () => {
    const id = randomUUID()
    let other = false
    await withBrandLock(id, async () => {
      await withBrandLock(randomUUID(), async () => {
        other = true
      })
    })
    expect(other).toBe(true)
    await expect(withBrandLock(id, () => Promise.reject(new Error('storage')))).rejects.toThrow()
    await expect(withBrandLock(id, () => Promise.resolve('free'))).resolves.toBe('free')
  })
})
