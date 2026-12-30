import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockH3 } from '~~/tests/helpers/endpoint-fixtures'

// The limit of brands. What happens to a brand nobody gets access to:
// copy-brand.pg.test.ts.

vi.mock('h3', () => mockH3())
let brands = 0
vi.mock('~~/server/db', () => ({ db: { $count: async () => brands } }))
vi.mock('~~/server/lib/authorizer', () => ({}))
vi.mock('~~/server/lib/delete-brand', () => ({}))
const denied = vi.fn()
const failedOpen = vi.fn()
vi.mock('~~/server/lib/metrics', () => ({
  recordQuotaDenial: denied,
  recordQuotaFailOpen: failedOpen,
}))
let plan: object | null = null
vi.mock('~~/server/lib/entitlements', async (original) => ({
  ...(await original<typeof import('./entitlements')>()),
  getStudioEntitlements: async () => plan,
}))
const { assertRoomForBrand } = await import('./new-brand')

beforeEach(() => vi.clearAllMocks())
const limitOf = (projects: number) => ({
  planKey: 'small',
  planState: 'active',
  limits: { 'studio.projects': projects },
})

describe('assertRoomForBrand', () => {
  it('refuses at the limit and says what it is, and not before', async () => {
    plan = limitOf(3)
    brands = 2
    await expect(assertRoomForBrand('o1')).resolves.toBeUndefined()
    expect(denied).not.toHaveBeenCalled()
    brands = 3
    await expect(assertRoomForBrand('o1')).rejects.toMatchObject({
      statusCode: 403,
      data: { code: 'quota_exceeded', limit: 3, planKey: 'small' },
    })
    expect(denied).toHaveBeenCalledOnce()
    expect(failedOpen).not.toHaveBeenCalled()
  })

  it('does not lock a team out when the limit is not known', async () => {
    plan = null
    brands = 99
    await expect(assertRoomForBrand('o1')).resolves.toBeUndefined()
    expect(failedOpen).toHaveBeenCalledOnce()
  })
})
