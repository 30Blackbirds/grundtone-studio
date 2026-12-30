// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { computed, h, ref, Suspense } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OnboardingStepHeader from '~~/components/onboarding/OnboardingStepHeader.vue'
import { uiStubs } from '~~/tests/helpers/ui-stubs'
import Onboarding from './onboarding.vue'

const signOut = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('~~/lib/auth-client', () => ({ signOut }))

const state = ref({ step: 'org', orgSlug: null as string | null })
const features = ref<object | null>(null)

beforeEach(() => {
  state.value = { step: 'org', orgSlug: null }
  features.value = { createOrganizations: true }
  vi.stubGlobal('definePageMeta', vi.fn())
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useHead', vi.fn())
  vi.stubGlobal('useI18n', () => ({ t: (k: string) => k }))
  vi.stubGlobal('useFetch', async () => ({ data: features }))
  vi.stubGlobal('useOnboardingState', () => ({ state, stepIndex: ref(0) }))
  vi.stubGlobal('navigateTo', vi.fn())
})

async function open() {
  const step = (name: string) => ({ template: `<i data-step="${name}" />` })
  const w = mount(
    { render: () => h(Suspense, null, { default: () => h(Onboarding) }) },
    {
      global: {
        components: {
          ...uiStubs,
          ClientOnly: { template: '<div><slot /></div>' },
          OnboardingStepHeader,
          OnboardingOrgStep: step('org'),
          OnboardingProjectStep: step('project'),
          OnboardingTokensStep: step('tokens'),
          OnboardingInstallStep: step('install'),
        },
      },
    },
  )
  await flushPromises()
  return w
}

describe('the first steps', () => {
  it('starts with the team, and offers no way past it: there is nowhere to go yet', async () => {
    const w = await open()
    expect(w.find('[data-step="org"]').exists()).toBe(true)
    expect(w.text()).not.toContain('onboarding.skip')
  })

  it('leads to the new team when the rest can wait', async () => {
    state.value = { step: 'project', orgSlug: 'blackhearts' }
    expect((await open()).find('a').attributes('href')).toBe('/orgs/blackhearts')
  })

  it('someone who may not make a team is told what to do, and can sign out', async () => {
    features.value = { createOrganizations: false }
    const w = await open()
    expect(w.find('[data-step]').exists()).toBe(false)
    expect(w.text()).toContain('onboarding.noTeam.title')
    await w.find('button').trigger('click')
    await flushPromises()
    expect(signOut).toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledWith('/login')
  })

  it('no answer is not a no', async () => {
    features.value = null
    expect((await open()).find('[data-step="org"]').exists()).toBe(true)
  })
})
