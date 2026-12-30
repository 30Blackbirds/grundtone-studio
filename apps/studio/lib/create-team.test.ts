import { beforeEach, describe, expect, it, vi } from 'vitest'

const { create, setActive } = vi.hoisted(() => ({ create: vi.fn(), setActive: vi.fn() }))
vi.mock('~~/lib/auth-client', () => ({ organization: { setActive } }))
vi.mock('~~/lib/org-writes', () => ({ orgWrites: { create } }))
const { createTeam } = await import('./create-team')

const made = { data: { id: 'o1' }, error: null }
const refused = (code?: string) => ({ data: null, error: { status: 409, code } })

beforeEach(() => {
  create.mockReset().mockResolvedValue(made)
  setActive.mockClear()
})

describe('createTeam', () => {
  it('makes the address from the name, and opens the team', async () => {
    expect(await createTeam('Blå Øjne')).toEqual({ data: { slug: 'bla-ojne' }, error: null })
    expect(create).toHaveBeenCalledWith({ name: 'Blå Øjne', slug: 'bla-ojne' })
    expect(setActive).toHaveBeenCalledWith({ organizationId: 'o1' })
  })

  it('a name with no letters it can use still gets an address', async () => {
    expect((await createTeam('東京')).data?.slug).toBe('team')
  })

  it.each(['slug_taken', 'ORGANIZATION_ALREADY_EXISTS'])(
    'a taken address (%s) gets an ending, and is tried once more',
    async (code) => {
      create.mockResolvedValueOnce(refused(code))
      expect((await createTeam('Blackhearts')).data?.slug).toMatch(/^blackhearts-[0-9a-f]{6}$/)
      create.mockReset().mockResolvedValue(refused(code))
      expect((await createTeam('Blackhearts')).error?.code).toBe(code)
      expect(create).toHaveBeenCalledTimes(2)
    },
  )

  it('any other refusal is passed on at once', async () => {
    create.mockResolvedValue(refused('forbidden'))
    expect((await createTeam('Blackhearts')).error?.code).toBe('forbidden')
    expect(create).toHaveBeenCalledTimes(1)
    expect(setActive).not.toHaveBeenCalled()
  })
})
