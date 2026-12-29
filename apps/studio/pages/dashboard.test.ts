// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Where a person lands after sign-in. "No teams" must be an ANSWER, never what
// the page starts with or what a failed call leaves behind: a person with a
// team was once sent to the first steps that way.
const list = vi.fn()
const getSession = vi.fn()
vi.mock('~~/lib/auth-client', () => ({
  organization: { list: () => list() },
  authClient: { getSession: () => getSession() },
}))
const Start = (await import('./dashboard.vue')).default

const navigateTo = vi.fn()
const orgs = [
  { id: 'o1', slug: 'blackhearts' },
  { id: 'o2', slug: 'runaways' },
]

async function open() {
  const page = mount(Start, {
    global: {
      stubs: {
        GTAlert: { props: ['heading'], template: '<p role="alert">{{ heading }}<slot /></p>' },
        GTButton: { template: '<button><slot /></button>' },
        GTSpinner: true,
      },
    },
  })
  await flushPromises()
  return page
}

beforeEach(() => {
  navigateTo.mockClear()
  vi.stubGlobal('definePageMeta', vi.fn())
  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('useI18n', () => ({ t: (k: string) => k }))
  list.mockResolvedValue({ data: orgs, error: null })
  getSession.mockResolvedValue({ data: { session: { activeOrganizationId: 'o2' } } })
})

describe('the page after sign-in', () => {
  it('goes on to the team last visited', async () => {
    await open()
    expect(navigateTo).toHaveBeenCalledWith('/orgs/runaways', { replace: true })
  })

  it('goes on to the first team when the last one is gone', async () => {
    getSession.mockResolvedValue({ data: { session: { activeOrganizationId: 'left' } } })
    await open()
    expect(navigateTo).toHaveBeenCalledWith('/orgs/blackhearts', { replace: true })
  })

  it('goes on to the first steps when the server says there is no team', async () => {
    list.mockResolvedValue({ data: [], error: null })
    await open()
    expect(navigateTo).toHaveBeenCalledWith('/onboarding', { replace: true })
  })

  it('stays, says so and can try again when the server does not answer', async () => {
    list.mockResolvedValue({ data: null, error: { status: 500 } })
    const page = await open()
    expect(navigateTo).not.toHaveBeenCalled()
    expect(page.find('[role=alert]').text()).toContain('start.failed')

    list.mockResolvedValue({ data: orgs, error: null })
    await page.find('button').trigger('click')
    await flushPromises()
    expect(navigateTo).toHaveBeenCalledWith('/orgs/runaways', { replace: true })
  })
})
