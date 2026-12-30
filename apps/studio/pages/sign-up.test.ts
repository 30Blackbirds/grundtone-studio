// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { GTButton } from '@grundtone/vue'
import { computed, defineComponent, h, ref, Suspense, watch, type Component } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSignUp } from '~~/composables/useSignUp'
import InvitationAnswer from '~~/components/InvitationAnswer.vue'
import Invitation from './invitations/[token].vue'
import ProjectInvitation from './invitations/project/[token].vue'
import SignUp from './signup.vue'
import VerifyEmail from './verify-email.vue'

// Making one of Studio's own accounts (AUTH_MODE=local).
const signUpMock = vi.hoisted(() => vi.fn())
const postMock = vi.hoisted(() => vi.fn())
const resendMock = vi.hoisted(() => vi.fn())
const puzzle = vi.hoisted(() => vi.fn(async () => 'answer'))
vi.mock('~~/lib/auth-client', () => ({
  signUp: { email: signUpMock },
  authClient: {
    $fetch: postMock,
    sendVerificationEmail: resendMock,
    getSession: async () => ({ data: null }),
  },
  organization: {},
}))
vi.mock('~~/composables/useAltcha', () => ({ solveAltchaChallenge: puzzle }))

const INVITATION = '/invitations/abc-123'
const mode = ref('local')
const policy = ref<string | undefined>('invite')
let query: Record<string, string> = {}

const box = (tag: string) =>
  defineComponent({
    props: ['modelValue', 'heading', 'title', 'disabled'],
    emits: ['update:modelValue'],
    setup(props, { slots, emit }) {
      return () =>
        tag === 'input'
          ? h('input', {
              value: props.modelValue,
              onInput: (e: Event) =>
                emit('update:modelValue', (e.target as HTMLInputElement).value),
            })
          : h(tag, { disabled: props.disabled }, [props.title, props.heading, slots.default?.()])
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
  stubs: {
    NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
  },
}

async function fillIn() {
  const w = mount(SignUp, { global })
  const [name, email, password] = w.findAll('input')
  await name!.setValue('Lydia Lunch')
  await email!.setValue('lydia@example.com')
  await password?.setValue('kool-thing-again')
  await w.find('form').trigger('submit')
  await flushPromises()
  return w
}

beforeEach(() => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('definePageMeta', vi.fn())
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  vi.stubGlobal('useRoute', () => ({ query }))
  vi.stubGlobal('useAuthMode', () => mode)
  vi.stubGlobal('useFetch', () => ({ data: computed(() => ({ signUp: policy.value })) }))
  vi.stubGlobal('useSignUp', useSignUp)
  vi.stubGlobal('navigateTo', vi.fn())
  mode.value = 'local'
  policy.value = 'invite'
  query = { redirect: INVITATION }
  signUpMock.mockReset().mockResolvedValue({ error: null })
  postMock.mockReset().mockResolvedValue({ error: null })
  resendMock.mockReset().mockResolvedValue({ error: null })
  puzzle.mockClear()
})

describe('/signup', () => {
  it('an invited person gets the form, and keeps the invitation all the way', async () => {
    const w = await fillIn()
    expect(postMock).toHaveBeenCalledWith('/sign-up/email', {
      method: 'POST',
      body: { name: 'Lydia Lunch', email: 'lydia@example.com', callbackURL: INVITATION },
    })
    expect(w.findAll('input')).toHaveLength(2)
    expect(puzzle).not.toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledWith({
      path: '/verify-email',
      query: { email: 'lydia@example.com', redirect: INVITATION },
    })
    expect(w.find('a').attributes('data-to')).toContain(INVITATION)
  })

  it.each([
    ['invite', undefined, 'inviteOnly'],
    ['invite', '/dashboard', 'inviteOnly'],
    ['invite', 'https://evil.example.net/invitations/abc', 'inviteOnly'],
    ['closed', INVITATION, 'closed'],
  ])('%s, coming from %s: says %s and shows no form', (is, redirect, text) => {
    policy.value = is
    query = redirect ? { redirect } : {}
    const w = mount(SignUp, { global })
    expect(w.find('form').exists()).toBe(false)
    expect(w.text()).toContain(`auth.signup.${text}`)
  })

  it('open: anyone gets the form', async () => {
    policy.value = 'open'
    query = {}
    await fillIn()
    expect(postMock).toHaveBeenCalled()
  })

  it.each(['sign_up_closed', 'sign_up_other_address', 'mail_unavailable'])(
    'explains %s in the language of the reader, and keeps the form',
    async (code) => {
      postMock.mockResolvedValue({ error: { message: 'English', data: { code } } })
      const w = await fillIn()
      expect(w.text()).toContain(`auth.login.errors.${code}`)
      expect(w.text()).not.toContain('English')
      expect((w.findAll('input')[1]!.element as HTMLInputElement).value).toBe('lydia@example.com')
      expect(navigateTo).not.toHaveBeenCalled()
    },
  )

  it('with the separate sign-in service nothing changes', async () => {
    mode.value = 'better-auth'
    policy.value = 'open'
    await fillIn()
    expect(signUpMock.mock.calls[0]![0]).toMatchObject({
      password: 'kool-thing-again',
      callbackURL: '/dashboard',
      fetchOptions: { headers: { 'x-captcha-response': 'answer' } },
    })
    expect(navigateTo).toHaveBeenCalledWith({
      path: '/verify-email',
      query: { email: 'lydia@example.com' },
    })
  })

  it('company sign-in has no sign-up', () => {
    mode.value = 'oidc'
    mount(SignUp, { global })
    expect(navigateTo).toHaveBeenCalledWith('/login')
  })
})

describe('/verify-email', () => {
  it.each([
    [INVITATION, INVITATION],
    ['//evil.example.net', '/dashboard'],
  ])('a new link leads on to %s as %s', async (redirect, callbackURL) => {
    query = { email: 'lydia@example.com', redirect }
    const w = mount(VerifyEmail, { global })
    await w.find('button').trigger('click')
    await flushPromises()
    expect(resendMock).toHaveBeenCalledWith({ email: 'lydia@example.com', callbackURL })
  })
})

describe('the page of an invitation', () => {
  // The real button: without `as` it takes a href and does nothing with it.
  async function open(page: Component, path: string) {
    vi.stubGlobal('useRoute', () => ({ path, query: {}, params: { token: 'abc-123' } }))
    vi.stubGlobal('useRequestHeaders', () => ({}))
    vi.stubGlobal('useAsyncData', async () => ({
      data: ref({ expired: false, status: 'pending', projectName: 'Goo', role: 'editor' }),
      error: ref(null),
    }))
    const w = mount(
      { render: () => h(Suspense, null, { default: () => h(page) }) },
      { global: { ...global, components: { ...global.components, GTButton, InvitationAnswer } } },
    )
    await flushPromises()
    return w
  }

  it.each([
    [Invitation, '/invitations/abc-123'],
    [ProjectInvitation, '/invitations/project/abc-123'],
  ])('leads a new person to sign-up and back', async (page, path) => {
    const link = (await open(page, path)).find(`a[href="/signup?redirect=${path}"]`)
    expect(link.text()).toBe('auth.signup.submit')
  })

  it('offers no sign-up where nobody can sign up', async () => {
    policy.value = 'closed'
    const w = await open(Invitation, '/invitations/abc-123')
    expect(w.text()).toContain('auth.login.submit')
    expect(w.text()).not.toContain('auth.signup.submit')
  })
})
