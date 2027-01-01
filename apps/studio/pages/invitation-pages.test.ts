// @vitest-environment happy-dom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { type Component, computed, defineComponent, h, ref, Suspense } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InvitationAnswer from '~~/components/InvitationAnswer.vue'
import { uiStubs } from '~~/tests/helpers/ui-stubs'
import TeamInvitation from './invitations/[token].vue'
import BrandInvitation from './invitations/project/[token].vue'

const auth = vi.hoisted(() => ({ session: vi.fn(), signOut: vi.fn(), invitation: vi.fn() }))
vi.mock('~~/lib/auth-client', () => ({
  authClient: { getSession: auth.session, signOut: auth.signOut },
  organization: {
    getInvitation: auth.invitation,
    setActive: vi.fn(),
    rejectInvitation: vi.fn(),
  },
}))
const request = vi.fn()
const mode = ref('local')
const signedIn = { data: { session: {}, user: { email: 'nick@example.com' } } }
const team = {
  organizationName: 'Sort Sol',
  organizationSlug: 'sort-sol',
  role: 'editor',
  invitedBy: 'Knud Odde',
  clients: [],
  brands: [],
}
const brand = { status: 'pending', expired: false, projectName: 'Goo', role: 'editor' }

enableAutoUnmount(afterEach)
beforeEach(() => {
  mode.value = 'local'
  request.mockReset()
  auth.session.mockReset().mockResolvedValue(signedIn)
  auth.signOut.mockReset().mockResolvedValue({})
  auth.invitation.mockReset().mockResolvedValue({ data: null })
  vi.stubGlobal('definePageMeta', vi.fn())
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('useI18n', () => ({
    t: (k: string, p?: object) => (p ? `${k}${JSON.stringify(p)}` : k),
  }))
  vi.stubGlobal('useRequestHeaders', () => ({}))
  vi.stubGlobal('useFetch', async () => ({ data: ref({}) }))
  vi.stubGlobal('useAuthMode', () => mode)
  vi.stubGlobal('useSignUp', () => ({ allowed: ref(true) }))
  vi.stubGlobal('useAsyncData', async (_: unknown, run: () => Promise<unknown>) => ({
    data: ref(await run()),
  }))
  vi.stubGlobal('navigateTo', vi.fn())
  vi.stubGlobal('$fetch', request)
})

async function open(page: Component, path: string) {
  vi.stubGlobal('useRoute', () => ({ path, query: {}, params: { token: 'abc' } }))
  const AuthCard = defineComponent({
    props: ['title'],
    template: `<div><h1>{{ title }}</h1><slot /></div>`,
  })
  const w = mount(
    { render: () => h(Suspense, null, { default: () => h(page) }) },
    { global: { components: { ...uiStubs, AuthCard, InvitationAnswer } } },
  )
  await flushPromises()
  return w
}
const press = async (w: Awaited<ReturnType<typeof open>>, text: string) => {
  await w
    .findAll('button')
    .find((b) => b.text() === text)!
    .trigger('click')
  await flushPromises()
}

describe('an invitation to a team', () => {
  beforeEach(() => void request.mockResolvedValueOnce(team))

  it('says who is signed in, joins on a press, and goes on to the team', async () => {
    const w = await open(TeamInvitation, '/invitations/abc')
    expect(w.text()).toContain('invitation.signedInAs{"email":"nick@example.com"}')
    expect(request.mock.calls).toEqual([['/api/org-invitations/abc']])
    request.mockResolvedValueOnce({})
    await press(w, 'invitation.accept')
    expect(request).toHaveBeenCalledWith('/api/org-invitations/abc/accept', { method: 'POST' })
    expect(navigateTo).toHaveBeenCalledWith('/orgs/sort-sol')
  })

  it('says the team, the role, who invited, and what it is for', async () => {
    request.mockReset().mockResolvedValueOnce({ ...team, clients: ['Goo'], brands: ['Dirty'] })
    const text = (await open(TeamInvitation, '/invitations/abc')).text()
    for (const part of [
      'invitation.body{"org":"Sort Sol"}',
      'members.roles.editor',
      'invitation.by{"name":"Knud Odde"}',
      'invitation.reach{"names":"Goo, Dirty"}',
    ]) {
      expect(text).toContain(part)
    }
  })

  it('the wrong account is told so in our words, and can be changed', async () => {
    const w = await open(TeamInvitation, '/invitations/abc')
    request.mockRejectedValueOnce({ statusCode: 404, statusMessage: 'Invitation not found' })
    await press(w, 'invitation.accept')
    expect(w.text()).toContain('invitation.errors.invalid')
    expect(w.text()).not.toContain('Invitation not found')
    await press(w, 'invitation.otherAccount')
    expect(auth.signOut).toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledWith('/login?redirect=/invitations/abc')
  })

  it('declines, and stays with the reason when that fails', async () => {
    const w = await open(TeamInvitation, '/invitations/abc')
    request.mockRejectedValueOnce({ statusCode: 404 })
    await press(w, 'invitation.reject')
    expect(request).toHaveBeenLastCalledWith('/api/org-invitations/abc/decline', { method: 'POST' })
    expect(w.text()).toContain('invitation.errors.invalid')
    expect(navigateTo).not.toHaveBeenCalled()
    request.mockResolvedValueOnce(team).mockResolvedValueOnce({ ok: true })
    await press(await open(TeamInvitation, '/invitations/abc'), 'invitation.reject')
    expect(navigateTo).toHaveBeenCalledWith('/dashboard')
  })

  it('says so when there is no such invitation, and offers nothing to press', async () => {
    request.mockReset().mockRejectedValueOnce({ statusCode: 404 })
    const w = await open(TeamInvitation, '/invitations/abc')
    expect(w.text()).toContain('invitation.notFound')
    expect(w.find('button').exists()).toBe(false)
  })

  it('separate sign-in service: signed out is asked to sign in, not shown an empty page', async () => {
    mode.value = 'better-auth'
    auth.session.mockResolvedValue({ data: null })
    const out = await open(TeamInvitation, '/invitations/abc')
    expect(out.text()).toContain('invitation.signInRequired')
    auth.session.mockResolvedValue(signedIn)
    expect((await open(TeamInvitation, '/invitations/abc')).text()).toContain('invitation.notFound')
  })
})

describe('an invitation to a brand', () => {
  const path = '/invitations/project/abc'

  it('names the brand and the role, but not the invited address', async () => {
    request.mockResolvedValueOnce({ ...brand, email: 'lydia@example.com' })
    const text = (await open(BrandInvitation, path)).text()
    expect(text).toContain('"project":"Goo"')
    expect(text).toContain('members.roles.editor')
    expect(text).not.toContain('lydia@example.com')
  })

  it.each([
    ['expired', { ...brand, expired: true }, 'projectInvitation.expired'],
    ['used', { ...brand, status: 'accepted' }, 'invitation.notFound'],
  ])('%s: says so, with nothing to press', async (_, answer, text) => {
    request.mockResolvedValueOnce(answer)
    const w = await open(BrandInvitation, path)
    expect(w.text()).toContain(text)
    expect(w.find('button').exists()).toBe(false)
  })

  it('declines', async () => {
    request.mockResolvedValue(brand)
    await press(await open(BrandInvitation, path), 'invitation.reject')
    expect(request).toHaveBeenLastCalledWith('/api/invitations/project/abc/decline', {
      method: 'POST',
    })
    expect(navigateTo).toHaveBeenCalledWith('/dashboard')
  })
})
