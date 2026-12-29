// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'

import Login from './login.vue'

// Pins task #13: the login page's magic-link path — send via
// signIn.magicLink with the shared email field + redirect callback, show the
// sent-state, and refuse to fire without an email.
const magicLinkMock = vi.fn(async (_args: unknown) => ({ error: null }))
const emailMock = vi.fn(async (_args: unknown): Promise<{ error: unknown }> => ({ error: null }))
const sendLinkMock = vi.fn(async (_args: unknown) => ({ error: null }))
vi.mock('~~/lib/auth-client', () => ({
  authClient: { sendVerificationEmail: (args: unknown) => sendLinkMock(args) },
  signIn: {
    email: (args: unknown) => emailMock(args),
    magicLink: (args: unknown) => magicLinkMock(args),
  },
}))
vi.mock('~~/composables/useAltcha', () => ({
  solveAltchaChallenge: vi.fn(async () => 'altcha-token'),
}))

vi.stubGlobal('useRoute', () => ({ query: {} }))
vi.stubGlobal('navigateTo', vi.fn())
vi.stubGlobal('useAuthMode', () => ref('better-auth'))
vi.stubGlobal('useEmailLinks', () => ref(true))
vi.stubGlobal('definePageMeta', vi.fn())
const companySignIn = ref(false)
vi.stubGlobal('useCompanySignIn', () => companySignIn)
const maySignUp = ref(true)
vi.stubGlobal('useSignUp', () => ({
  allowed: maySignUp,
  next: ref('/invitations/abc'),
  linkTo: (path: string) => path,
}))
vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key}(${JSON.stringify(params)})` : key,
}))

function stub(name: string, tag = 'div') {
  return defineComponent({
    name,
    props: ['modelValue', 'label', 'variant', 'heading', 'loading', 'type', 'block', 'title'],
    emits: ['update:modelValue', 'click'],
    setup(props, { slots, emit }) {
      return () =>
        h(
          tag,
          {
            'data-test': name,
            'data-heading': props.heading,
            onClick: () => emit('click'),
            ...(tag === 'input'
              ? {
                  value: props.modelValue,
                  onInput: (e: Event) =>
                    emit('update:modelValue', (e.target as HTMLInputElement).value),
                }
              : {}),
          },
          [props.heading, slots.default?.()],
        )
    },
  })
}

const global = {
  components: {
    AuthCard: defineComponent({
      props: ['title'],
      setup(_, { slots }) {
        return () => h('div', slots.default?.())
      },
    }),
    GTInput: stub('GTInput', 'input'),
    GTPasswordInput: stub('GTPasswordInput', 'input'),
    GTAlert: stub('GTAlert'),
    GTButton: stub('GTButton', 'button'),
  },
  mocks: { $t: (k: string) => k },
  stubs: { NuxtLink: { template: '<a><slot /></a>' } },
}

function magicButton(w: ReturnType<typeof mount>) {
  return w.findAll('[data-test="GTButton"]').find((b) => b.text().includes('magicLink.send'))!
}

beforeEach(() => magicLinkMock.mockClear())

describe('login magic-link', () => {
  it('sends the link with the shared email + redirect callback and shows sent-state', async () => {
    const w = mount(Login, { global })
    await w.find('[data-test="GTInput"]').setValue('user@example.com')
    await magicButton(w).trigger('click')
    await flushPromises()

    expect(magicLinkMock).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'user@example.com',
        callbackURL: '/dashboard',
        fetchOptions: { headers: { 'x-captcha-response': 'altcha-token' } },
      }),
    )
    expect(w.text()).toContain('magicLink.sentHeading')
    expect(w.text()).toContain('user@example.com')
  })

  it('refuses to send without an email — inline error, no call', async () => {
    const w = mount(Login, { global })
    await magicButton(w).trigger('click')
    await flushPromises()

    expect(magicLinkMock).not.toHaveBeenCalled()
    expect(w.text()).toContain('magicLink.emailRequired')
  })
})

// In oidc mode the page hands over to the IdP instead of showing a password form.
describe('login in oidc mode', () => {
  afterEach(() => {
    vi.stubGlobal('useRoute', () => ({ query: {} }))
    vi.stubGlobal('useAuthMode', () => ref('better-auth'))
  })

  it.each(['not_allowed', 'cancelled', 'expired', 'unavailable'])(
    'says why it did not go through (%s), and offers another try',
    (company) => {
      vi.stubGlobal('useAuthMode', () => ref('oidc'))
      vi.stubGlobal('useRoute', () => ({ query: { company } }))
      const w = mount(Login, { global })
      expect(w.text()).toContain(`auth.oidc.errors.${company}`)
      expect(w.text()).toContain('auth.oidc.retry')
    },
  )

  it('shows nothing for a reason it does not know', () => {
    vi.stubGlobal('useAuthMode', () => ref('oidc'))
    vi.stubGlobal('useRoute', () => ({ query: { company: 'call 555-0100' } }))
    expect(mount(Login, { global }).text()).not.toContain('auth.oidc.errors')
  })

  it('shows one continue link to /api/oidc/login carrying the redirect, and no form', async () => {
    vi.stubGlobal('useAuthMode', () => ref('oidc'))
    vi.stubGlobal('useRoute', () => ({ query: { redirect: '/orgs/acme' } }))
    const w = mount(Login, { global })
    await flushPromises()
    expect(w.find('form').exists()).toBe(false)
    const link = w.findAll('[data-test="GTButton"]')
    expect(link).toHaveLength(1)
    expect(link[0]!.text()).toBe('auth.oidc.continue')
    // A button element ignores `href`: it must be a link.
    expect(link[0]!.attributes()).toMatchObject({
      as: 'a',
      href: '/api/oidc/login?next=%2Forgs%2Facme',
    })
  })
})

// Studio's own accounts: links by e-mail when there is a mail server, sign-up when it is allowed.
describe('login in local mode', () => {
  beforeEach(() => {
    emailMock.mockReset()
    vi.stubGlobal('navigateTo', vi.fn())
    vi.stubGlobal('useAuthMode', () => ref('local'))
  })
  afterEach(() => {
    vi.stubGlobal('useAuthMode', () => ref('better-auth'))
    vi.stubGlobal('useEmailLinks', () => ref(true))
  })

  it('offers the password form, a link by e-mail and a new password, and sign-up only when allowed', () => {
    maySignUp.value = false
    const w = mount(Login, { global })
    expect(w.find('form').exists()).toBe(true)
    for (const key of ['magicLink.send', 'forgotPassword']) expect(w.text()).toContain(key)
    for (const key of ['createAccount', 'auth.oidc']) expect(w.text()).not.toContain(key)
    maySignUp.value = true
    expect(mount(Login, { global }).text()).toContain('createAccount')
  })

  it('offers company sign-in too when it is set up, also without a mail server', () => {
    companySignIn.value = true
    for (const links of [true, false]) {
      vi.stubGlobal('useEmailLinks', () => ref(links))
      const w = mount(Login, { global })
      expect(w.find('form').exists()).toBe(true)
      expect(w.text()).toContain('auth.login.or')
      const link = w.findAll('[data-test="GTButton"]').at(-1)!
      expect(link.text()).toBe('auth.oidc.company')
      expect(link.attributes()).toMatchObject({
        as: 'a',
        href: '/api/oidc/login?next=%2Fdashboard',
      })
    }
    companySignIn.value = false
  })

  it('offers no link by e-mail without a mail server', () => {
    vi.stubGlobal('useEmailLinks', () => ref(false))
    const w = mount(Login, { global })
    expect(w.text()).not.toContain('magicLink.send')
    expect(w.text()).toContain('forgotPassword')
  })

  it('says how long a link from Studio itself lasts, and asks for no puzzle', async () => {
    const w = mount(Login, { global })
    await w.find('[data-test="GTInput"]').setValue('joan@example.com')
    await magicButton(w).trigger('click')
    await flushPromises()
    expect(magicLinkMock).toHaveBeenCalledWith(
      expect.objectContaining({ fetchOptions: { headers: {} } }),
    )
    expect(w.text()).toContain('magicLink.sentBodyOwn')
  })

  it('sends someone with an unconfirmed address a new link, and says so', async () => {
    emailMock.mockResolvedValue({ error: { data: { code: 'email_unverified' } } })
    const w = mount(Login, { global })
    await w.find('[data-test="GTInput"]').setValue('joan@example.com')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(sendLinkMock).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'joan@example.com' }),
    )
    expect(navigateTo).toHaveBeenCalledWith({
      path: '/verify-email',
      query: { email: 'joan@example.com', redirect: '/invitations/abc' },
    })
  })

  it('goes on after a good password', async () => {
    emailMock.mockResolvedValue({ error: null })
    await mount(Login, { global }).find('form').trigger('submit')
    await flushPromises()
    expect(navigateTo).toHaveBeenCalledWith('/dashboard')
  })

  it.each([
    'invalid_credentials',
    'email_unverified',
    'account_disabled',
    'too_many_attempts',
    'unavailable',
  ])("explains %s in the reader's language, and stays", async (code) => {
    vi.stubGlobal('useEmailLinks', () => ref(false))
    emailMock.mockResolvedValue({ error: { message: 'English from the server', data: { code } } })
    const w = mount(Login, { global })
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain(`auth.login.errors.${code}`)
    expect(w.text()).not.toContain('English from the server')
    expect(navigateTo).not.toHaveBeenCalled()
  })
})
