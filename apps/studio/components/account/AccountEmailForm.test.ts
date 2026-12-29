// @vitest-environment happy-dom

import { beforeEach, describe, it, expect, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'

import AccountEmailForm from './AccountEmailForm.vue'

// Pins the verify-email-mismatch fix: Better Auth sends the change-email
// confirmation to the CURRENT address (ownership proof), so the success copy
// must reference the current email — not claim the mail went to the new one.
let emailLinks = true
const changeEmailMock = vi.fn(async (_args: unknown) => ({ error: null }))
vi.mock('~~/lib/auth-client', () => ({
  changeEmail: (args: unknown) => changeEmailMock(args),
}))

vi.stubGlobal('useAccountIdentity', () =>
  ref({
    mode: 'better-auth',
    loaded: true,
    email: 'current@example.com',
    emailVerified: true,
    managedByIdp: false,
  }),
)
vi.stubGlobal('useEmailLinks', () => ref(emailLinks))
vi.stubGlobal('useRuntimeConfig', () => ({ public: { appUrl: 'https://studio.test' } }))
vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key}(${JSON.stringify(params)})` : key,
}))

const global = {
  components: {
    GTInput: defineComponent({
      props: ['modelValue', 'label', 'readonly'],
      emits: ['update:modelValue'],
      setup(props, { emit }) {
        return () =>
          h('input', {
            'data-test': 'gt-input',
            value: props.modelValue,
            readonly: props.readonly,
            onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).value),
          })
      },
    }),
    GTAlert: defineComponent({
      props: ['variant', 'heading'],
      setup(props) {
        return () =>
          h('div', { 'data-test': 'gt-alert', 'data-variant': props.variant }, props.heading)
      },
    }),
    GTButton: defineComponent({
      props: ['type', 'loading'],
      setup(props, { slots }) {
        return () => h('button', { type: props.type ?? 'button' }, slots.default?.())
      },
    }),
  },
  mocks: { $t: (k: string) => k },
}

describe('AccountEmailForm in oidc mode', () => {
  it('shows the stored e-mail and offers no change form: the IdP owns the address', async () => {
    vi.stubGlobal('useAccountIdentity', () =>
      ref({
        mode: 'oidc',
        loaded: true,
        email: 'o@example.com',
        emailVerified: false,
        managedByIdp: true,
      }),
    )
    try {
      const w = mount(AccountEmailForm, { global })
      expect(w.findAll('[data-test="gt-input"]')).toHaveLength(1)
      expect(w.find('form').exists()).toBe(false)
      expect(w.text()).toContain('account.email.managedByIdp')
      expect(w.text()).toContain('account.profile.emailNotVerified')
    } finally {
      vi.stubGlobal('useAccountIdentity', () =>
        ref({
          mode: 'better-auth',
          loaded: true,
          email: 'current@example.com',
          emailVerified: true,
          managedByIdp: false,
        }),
      )
    }
  })
})

describe("AccountEmailForm with Studio's own accounts", () => {
  const waiting = { newEmail: 'new@example.com', waitingFor: 'current' }
  const stubs = {
    AccountEmailWaiting: {
      props: ['email', 'newEmail', 'waitingFor'],
      emits: ['cancelled'],
      template: '<a @click="$emit(\'cancelled\')">{{ email }} {{ newEmail }} {{ waitingFor }}</a>',
    },
  }
  function open(answers: unknown[]) {
    vi.stubGlobal('useAccountIdentity', () =>
      ref({ mode: 'local', loaded: true, email: 'current@example.com', emailVerified: true }),
    )
    vi.stubGlobal(
      '$fetch',
      vi.fn(async () => ({ waiting: answers.shift() ?? null })),
    )
    return mount(AccountEmailForm, { global: { ...global, stubs } })
  }

  it('shows the waiting change after asking, and the form again when it is cancelled', async () => {
    const w = open([null, waiting])
    await flushPromises()
    expect(w.text()).toContain('account.email.flowHintOwn')
    await w.findAll('[data-test="gt-input"]')[1]!.setValue('new@example.com')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.find('form').exists()).toBe(false)
    expect(w.find('a').text()).toBe('current@example.com new@example.com current')
    await w.find('a').trigger('click')
    expect(w.find('form').exists()).toBe(true)
  })

  it('without a mail server there is no form, and it says why', async () => {
    emailLinks = false
    const w = open([])
    await flushPromises()
    emailLinks = true
    expect(w.find('form').exists()).toBe(false)
    expect(w.text()).toContain('account.email.noMail')
  })
})

describe('AccountEmailForm', () => {
  beforeEach(() => {
    vi.stubGlobal('useAccountIdentity', () =>
      ref({ mode: 'better-auth', loaded: true, email: 'current@example.com', emailVerified: true }),
    )
  })

  it('success copy references the CURRENT email (where the confirmation is sent)', async () => {
    const w = mount(AccountEmailForm, { global })
    const inputs = w.findAll('[data-test="gt-input"]')
    await inputs[1].setValue('new@example.com')
    await w.find('form').trigger('submit')
    await flushPromises()

    const alert = w.find('[data-test="gt-alert"][data-variant="success"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('account.email.pending')
    expect(alert.text()).toContain('current@example.com')
    expect(alert.text()).not.toContain('new@example.com')
  })

  it('always shows the flow hint about current-address confirmation', () => {
    const w = mount(AccountEmailForm, { global })
    expect(w.text()).toContain('account.email.flowHint')
  })
})
