// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { h, ref, Suspense } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { uiStubs } from '~~/tests/helpers/ui-stubs'
import Onboarding from './onboarding.vue'

const { signOut, createTeam } = vi.hoisted(() => ({
  signOut: vi.fn(async () => ({})),
  createTeam: vi.fn(),
}))
vi.mock('~~/lib/auth-client', () => ({ signOut }))
vi.mock('~~/lib/create-team', () => ({ createTeam }))

const { GTInput } = uiStubs
const features = ref<object | null>(null)
const navigateTo = vi.fn()

beforeEach(() => {
  features.value = { createOrganizations: true }
  navigateTo.mockClear()
  createTeam.mockReset().mockResolvedValue({ data: { slug: 'blackhearts' }, error: null })
  vi.stubGlobal('definePageMeta', vi.fn())
  vi.stubGlobal('useHead', vi.fn())
  vi.stubGlobal('useFetch', async () => ({ data: features }))
  vi.stubGlobal('refreshNuxtData', vi.fn())
  vi.stubGlobal('navigateTo', navigateTo)
})

async function open() {
  const w = mount(
    { render: () => h(Suspense, null, { default: () => h(Onboarding) }) },
    {
      global: {
        components: { ...uiStubs, ClientOnly: { template: '<div><slot /></div>' } },
      },
    },
  )
  await flushPromises()
  return w
}
async function nameIt(w: Awaited<ReturnType<typeof open>>) {
  w.findComponent(GTInput).vm.$emit('update:modelValue', ' Blackhearts ')
  await w.find('form').trigger('submit')
  await flushPromises()
}

describe('the first visit', () => {
  it('asks for the name of the team only, and goes on to its brands', async () => {
    const w = await open()
    expect(w.findAllComponents(GTInput)).toHaveLength(1)
    await nameIt(w)
    expect(createTeam).toHaveBeenCalledWith('Blackhearts')
    expect(refreshNuxtData).toHaveBeenCalledWith('org-context-orgs')
    expect(navigateTo).toHaveBeenCalledWith('/orgs/blackhearts')
  })

  it('a refusal stays on the page', async () => {
    createTeam.mockResolvedValue({ data: null, error: { status: 500 } })
    const w = await open()
    await nameIt(w)
    expect(w.text()).toContain('orgs.createError')
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('someone who may not make a team is told what to do, and can sign out', async () => {
    features.value = { createOrganizations: false }
    const w = await open()
    expect(w.find('form').exists()).toBe(false)
    expect(w.text()).toContain('onboarding.noTeam.title')
    await w.find('button').trigger('click')
    await flushPromises()
    expect(signOut).toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledWith('/login')
  })

  it('no answer is not a no', async () => {
    features.value = null
    expect((await open()).find('form').exists()).toBe(true)
  })
})
