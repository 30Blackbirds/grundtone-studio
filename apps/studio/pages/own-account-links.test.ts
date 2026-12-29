// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ChangeEmail from './change-email.vue'
import ForgotPassword from './forgot-password.vue'
import ResetPassword from './reset-password.vue'
import SignInLink from './sign-in-link.vue'
import Verify from './verify/index.vue'
import VerifyDone from './verify/done.vue'

// The pages behind the links of Studio's own accounts (AUTH_MODE=local).
type Answer = { error: unknown }
const post = vi.hoisted(() => vi.fn())
const resetMock = vi.hoisted(() => vi.fn())
const signOutMock = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('~~/lib/auth-client', () => ({
  authClient: {
    $fetch: post,
    signOut: signOutMock,
    sendVerificationEmail: vi.fn(),
    useSession: () => ({ value: { data: null }, __v_isRef: true }),
  },
  resetPassword: resetMock,
}))
vi.mock('~~/composables/useAltcha', () => ({ solveAltchaChallenge: vi.fn(async () => '') }))

const ok: Answer = { error: null }
const failed = (code: string): Answer => ({ error: { message: 'English', data: { code } } })
const query = ref<Record<string, string>>({})
const emailLinks = ref(true)

const box = (tag: string) =>
  defineComponent({
    props: ['modelValue', 'heading', 'title', 'label', 'disabled'],
    emits: ['update:modelValue'],
    setup(props, { slots, emit }) {
      return () =>
        h(
          tag,
          tag === 'input'
            ? {
                value: props.modelValue,
                onInput: (e: Event) =>
                  emit('update:modelValue', (e.target as HTMLInputElement).value),
              }
            : { disabled: props.disabled },
          tag === 'input' ? undefined : [props.title, props.heading, slots.default?.()],
        )
    },
  })
const global = {
  components: {
    AuthCard: box('div'),
    GTAlert: box('div'),
    GTInput: box('input'),
    GTPasswordInput: box('input'),
    GTButton: box('button'),
  },
  stubs: { NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } },
}
const open = (path: string) => window.history.replaceState(null, '', path)

beforeEach(() => {
  vi.stubGlobal('definePageMeta', vi.fn())
  vi.stubGlobal('useRoute', () => ({ query: query.value }))
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { appUrl: '' } }))
  vi.stubGlobal('useAuthMode', () => ref('local'))
  vi.stubGlobal('useEmailLinks', () => emailLinks)
  vi.stubGlobal('navigateTo', vi.fn())
  query.value = {}
  emailLinks.value = true
  sessionStorage.clear()
  post.mockReset().mockResolvedValue(ok)
  resetMock.mockReset().mockResolvedValue(ok)
})

describe('/sign-in-link', () => {
  it('waits for a press, takes the token off the address, and goes where the link says', async () => {
    open('/sign-in-link#token=abc&next=%2Forgs%2Facme')
    const w = mount(SignInLink, { global })
    await flushPromises()
    expect(post).not.toHaveBeenCalled()
    expect(window.location.href).not.toContain('abc')
    await w.find('button').trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/sign-in/link', { method: 'POST', body: { token: 'abc' } })
    expect(navigateTo).toHaveBeenCalledWith('/orgs/acme')
  })

  it.each(['//evil.example.net', '/\t/evil.example.net', 'https://evil.example.net'])(
    'does not leave Studio for %j',
    async (next) => {
      open(`/sign-in-link#${new URLSearchParams({ token: 'abc', next })}`)
      const w = mount(SignInLink, { global })
      await flushPromises()
      await w.find('button').trigger('click')
      await flushPromises()
      expect(navigateTo).toHaveBeenCalledWith('/dashboard')
    },
  )

  it('explains an expired link and offers a new one', async () => {
    post.mockResolvedValue(failed('link_expired'))
    open('/sign-in-link#token=abc')
    const w = mount(SignInLink, { global })
    await flushPromises()
    await w.find('button').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('auth.login.errors.link_expired')
    expect(w.find('a').attributes('href')).toBe('/login')
    expect(navigateTo).not.toHaveBeenCalled()
  })
})

describe('/sign-in-link when signed in as someone else', () => {
  it('offers to sign out, and then uses the same link', async () => {
    post.mockResolvedValueOnce(failed('link_wrong_account'))
    open('/sign-in-link#token=abc')
    const w = mount(SignInLink, { global })
    await flushPromises()
    await w.find('button').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('auth.login.errors.link_wrong_account')
    await w.find('button').trigger('click')
    await flushPromises()
    expect(signOutMock).toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledWith('/dashboard')
  })
})

describe('/change-email', () => {
  async function press(answer: object) {
    post.mockResolvedValueOnce(answer)
    open('/change-email#token=abc&email=joan%40example.com')
    const w = mount(ChangeEmail, { global })
    await flushPromises()
    expect(post).not.toHaveBeenCalled()
    expect(window.location.href).not.toContain('abc')
    await w.find('button').trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/change-email/confirm', {
      method: 'POST',
      body: { token: 'abc' },
    })
    return w
  }

  it.each(['sent', 'changed'])('waits for a press and says what happened: %s', async (step) => {
    const w = await press({ data: { step }, error: null })
    expect(w.text()).toContain(`changeEmail.${step}Heading`)
    expect(w.find('a').exists()).toBe(step === 'changed')
  })

  it('explains a used link, and lets another signed-in person sign out and go on', async () => {
    const used = await press(failed('link_invalid'))
    expect(used.text()).toContain('auth.login.errors.link_invalid')
    post.mockReset()
    const other = await press(failed('link_wrong_account'))
    post.mockResolvedValueOnce({ data: { step: 'sent' }, error: null })
    await other.find('button').trigger('click')
    await flushPromises()
    expect(signOutMock).toHaveBeenCalled()
    expect(other.text()).toContain('changeEmail.sentHeading')
  })
})

describe('/verify', () => {
  it('leaves the token in neither the address nor the state the router writes back', async () => {
    window.history.replaceState({ current: '/verify#token=abc' }, '', '/verify#token=abc')
    mount(Verify, { global })
    await flushPromises()
    expect(window.location.href).not.toContain('abc')
    expect(JSON.stringify(window.history.state)).not.toContain('abc')
  })

  it.each([
    [ok, '/verify/done'],
    [failed('link_expired'), '/verify/done?error=TOKEN_EXPIRED'],
    [failed('link_invalid'), '/verify/done?error=INVALID_TOKEN'],
    [failed('link_wrong_account'), '/verify/done?error=INVALID_USER'],
    [failed('unavailable'), '/verify/done?error=FAILED'],
  ])('answers %j with %s', async (answer, to) => {
    post.mockResolvedValue(answer)
    open('/verify#token=abc&email=joan%40example.com')
    const w = mount(Verify, { global })
    await flushPromises()
    expect(post).not.toHaveBeenCalled()
    await w.find('button').trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/verify-email', { method: 'POST', body: { token: 'abc' } })
    expect(navigateTo).toHaveBeenCalledWith(to, { replace: true })
  })

  it('goes on through sign-in to the invitation that led to the account', async () => {
    sessionStorage.setItem(
      'gt-verify-flow',
      JSON.stringify({ own: true, token: 'abc', next: '/invitations/xyz' }),
    )
    const w = mount(VerifyDone, { global: { ...global, mocks: { navigateTo } } })
    await flushPromises()
    await w.find('button').trigger('click')
    expect(navigateTo).toHaveBeenCalledWith({
      path: '/login',
      query: { redirect: '/invitations/xyz' },
    })
  })

  it('signing out of another account confirms with the same link', async () => {
    sessionStorage.setItem('gt-verify-flow', JSON.stringify({ own: true, token: 'abc' }))
    query.value = { error: 'INVALID_USER' }
    const w = mount(VerifyDone, { global })
    await flushPromises()
    await w.find('button').trigger('click')
    await flushPromises()
    expect(signOutMock).toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledWith('/verify/done', { replace: true })
  })

  it('when Studio could not answer, the same link can be tried again', async () => {
    sessionStorage.setItem('gt-verify-flow', JSON.stringify({ own: true, token: 'abc' }))
    query.value = { error: 'FAILED' }
    const w = mount(VerifyDone, { global })
    await flushPromises()
    expect(w.text()).toContain('verifyDone.failedTitle')
    await w.find('button').trigger('click')
    await flushPromises()
    expect(navigateTo).toHaveBeenCalledWith('/verify/done', { replace: true })
  })
})

describe('/reset-password', () => {
  async function submit(answer: Answer) {
    resetMock.mockResolvedValue(answer)
    open('/reset-password#token=abc')
    const w = mount(ResetPassword, { global })
    await flushPromises()
    for (const field of w.findAll('input')) await field.setValue('bad-reputation-again')
    await w.find('form').trigger('submit')
    await flushPromises()
    return w
  }

  it('sends the token from the fragment', async () => {
    const w = await submit(ok)
    expect(resetMock).toHaveBeenCalledWith({ newPassword: 'bad-reputation-again', token: 'abc' })
    expect(w.text()).toContain('auth.resetPassword.success')
  })

  it('carries on to the invitation after sign-in', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    open('/reset-password#token=abc&next=%2Finvitations%2Fxyz')
    const w = mount(ResetPassword, { global })
    await flushPromises()
    for (const field of w.findAll('input')) await field.setValue('bad-reputation-again')
    await w.find('form').trigger('submit')
    await flushPromises()
    vi.runAllTimers()
    vi.useRealTimers()
    expect(navigateTo).toHaveBeenCalledWith({
      path: '/login',
      query: { reset: 'success', redirect: '/invitations/xyz' },
    })
  })

  it('a used link offers a new one; a short password keeps the form', async () => {
    const used = await submit(failed('link_invalid'))
    expect(used.find('form').exists()).toBe(false)
    expect(used.text()).toContain('auth.resetPassword.requestNewLink')
    const short = await submit(failed('password_too_short'))
    expect(short.find('form').exists()).toBe(true)
    expect(short.text()).toContain('auth.login.errors.password_too_short')
  })

  it('no token is an invalid link', async () => {
    open('/reset-password')
    const w = mount(ResetPassword, { global })
    await flushPromises()
    expect(w.text()).toContain('auth.resetPassword.invalidToken')
  })
})

describe('/forgot-password', () => {
  it('without a mail server it says whom to ask, and shows no form', () => {
    emailLinks.value = false
    const w = mount(ForgotPassword, { global })
    expect(w.text()).toContain('auth.login.errors.mail_unavailable')
    expect(w.find('form').exists()).toBe(false)
  })
})
