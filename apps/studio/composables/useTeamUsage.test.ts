import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'

// Which team and which choice the numbers are asked for, and for whom there are none.
const fetched = vi.fn()
const route = reactive<{ query: Record<string, string> }>({ query: {} })
const replace = vi.fn()
const activeOrg = ref<{ id: string; slug: string } | null>(null)
const refreshOrgs = vi.fn()
let load: () => Promise<{ of: object } | null>
const error = ref<{ statusCode: number } | null>(null)

vi.stubGlobal('computed', computed)
vi.stubGlobal('useRoute', () => route)
vi.stubGlobal('useRouter', () => ({ replace }))
vi.stubGlobal('useOrgContext', () => ({ activeOrg, refreshOrgs }))
vi.stubGlobal('createError', (e: object) => Object.assign(new Error('no'), e))
vi.stubGlobal('$fetch', (url: string, o: object) => fetched(url, o))
vi.stubGlobal('useAsyncData', (_key: unknown, handler: typeof load) => {
  load = handler
  return { data: ref(null), error, status: ref('idle'), refresh: vi.fn() }
})
const { useTeamUsage } = await import('./useTeamUsage')
const acme = { id: 'org-1', slug: 'acme' }

beforeEach(() => {
  vi.clearAllMocks()
  fetched.mockResolvedValue({})
  refreshOrgs.mockResolvedValue(undefined)
  route.query = {}
  activeOrg.value = acme
  error.value = null
})

describe('the numbers on the dashboard', () => {
  it('are asked for with what the address says', async () => {
    useTeamUsage(ref('acme'))
    await load()
    expect(fetched).toHaveBeenLastCalledWith('/api/orgs/org-1/usage', {
      query: { days: '30', client: undefined, brand: undefined },
    })
    route.query = { days: '7', client: 'c1', brand: 'b1' }
    const answer = await load()
    expect(fetched).toHaveBeenLastCalledWith('/api/orgs/org-1/usage', {
      query: { days: '7', client: 'c1', brand: 'b1' },
    })
    expect(answer!.of).toEqual({ client: 'c1', brand: 'b1' })
    route.query = { days: '365' }
    expect(useTeamUsage(ref('acme')).days.value).toBe('30')
  })

  it('🔴 say which choice they are for, also when the address has moved on', async () => {
    useTeamUsage(ref('acme'))
    route.query = { brand: 'b1' }
    fetched.mockImplementation(async () => {
      route.query = { brand: 'b2' }
      return {}
    })
    expect((await load())!.of).toEqual({ client: 'all', brand: 'b1' })
  })

  it('wait for the list of teams', async () => {
    activeOrg.value = null
    refreshOrgs.mockImplementation(async () => {
      activeOrg.value = acme
    })
    useTeamUsage(ref('acme'))
    await load()
    expect(fetched).toHaveBeenCalledTimes(2)
  })

  it('🔴 end with "no access" for a person outside the team, and for billing', async () => {
    activeOrg.value = null
    const { noAccess } = useTeamUsage(ref('acme'))
    await expect(load()).rejects.toMatchObject({ statusCode: 403 })
    expect(fetched).not.toHaveBeenCalled()
    expect(noAccess.value).toBe(false)
    error.value = { statusCode: 403 }
    expect(noAccess.value).toBe(true)
  })

  it('a choice is put in the address, and "all" takes it out', () => {
    route.query = { days: '7', brand: 'b1' }
    useTeamUsage(ref('acme')).choose({ client: 'c1', brand: 'all' })
    expect(replace).toHaveBeenCalledWith({ query: { days: '7', client: 'c1' } })
  })
})
