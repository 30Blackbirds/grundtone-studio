// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { computed, defineComponent, h, ref, Suspense, watch, type Component } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { browserLabel } from '~~/utils/user-agent'
import AccountDataExport from './AccountDataExport.vue'
import AccountDeleteSection from './AccountDeleteSection.vue'
import AccountSessions from './AccountSessions.vue'

const { deleteUser, signOut, guard, session } = vi.hoisted(() => ({
  deleteUser: vi.fn(),
  signOut: vi.fn(),
  guard: vi.fn(),
  session: { current: null as unknown },
}))
vi.mock('~~/lib/auth-client', () => ({
  deleteUser,
  signOut,
  useSession: () => session.current,
}))
vi.mock('~~/composables/useAccountDeletionGuards', () => ({ checkAccountDeletionGuards: guard }))

const box = (tag: string) =>
  defineComponent({
    props: ['heading', 'title'],
    setup:
      (props, { slots }) =>
      () =>
        h(tag, [props.title, props.heading, slots.default?.()]),
  })
const global = {
  components: {
    GTAlert: box('div'),
    GTBadge: box('span'),
    GTButton: box('button'),
    GTCard: box('div'),
    GTPasswordInput: defineComponent({
      props: ['modelValue'],
      emits: ['update:modelValue'],
      template: `<input @input="$emit('update:modelValue', $event.target.value)" />`,
    }),
    GTConfirmDialog: defineComponent({
      props: ['open'],
      emits: ['confirm'],
      template: `<div v-if="open"><slot /><a @click="$emit('confirm')">confirm</a></div>`,
    }),
  },
  stubs: { NuxtLink: { template: '<i><slot /></i>' } },
}
const managedByIdp = ref(false)
const joan = { data: { user: { id: 'joan' } } }
const toast = { success: vi.fn() }
const request = vi.fn()

async function open(component: Component) {
  const w = mount(
    defineComponent({ render: () => h(Suspense, null, { default: () => h(component) }) }),
    { global },
  )
  await flushPromises()
  return w
}

beforeEach(() => {
  managedByIdp.value = false
  session.current = { value: joan }
  for (const mock of [deleteUser, signOut, guard, request, toast.success]) mock.mockReset()
  deleteUser.mockResolvedValue({ error: null })
  guard.mockResolvedValue({ blocked: false, soleOwnerOrgs: [] })
  vi.stubGlobal('useI18n', () => ({
    t: (k: string, p?: object) => (p ? `${k}${JSON.stringify(p)}` : k),
    locale: ref('en'),
  }))
  vi.stubGlobal('useToast', () => toast)
  vi.stubGlobal('useManagedByIdp', () => managedByIdp)
  vi.stubGlobal('useRequestHeaders', () => ({}))
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('useAsyncData', async (_: string, run: () => Promise<unknown>) => ({
    data: ref(await run()),
  }))
  vi.stubGlobal('navigateTo', vi.fn())
  vi.stubGlobal('$fetch', request)
  vi.stubGlobal('browserLabel', browserLabel)
  vi.stubGlobal('relativeTime', () => 'now')
})

describe('AccountSessions', () => {
  const at = '2026-01-01T12:00:00Z'
  const here = { id: 'a', current: true, userAgent: 'Firefox/1', createdAt: at, lastSeenAt: at }
  const phone = { ...here, id: 'b', current: false, userAgent: 'CriOS/1 iPhone' }

  it('puts this device first and gives it no button', async () => {
    request.mockResolvedValue({ sessions: [phone, here] })
    const rows = (await open(AccountSessions)).findAll('li')
    expect(rows[0]!.text()).toContain('Firefox')
    expect(rows[0]!.text()).toContain('account.sessions.current')
    expect(rows[0]!.find('button').exists()).toBe(false)
    expect(rows[1]!.text()).toContain('Chrome, iPhone')
    expect(rows[1]!.find('button').exists()).toBe(true)
  })

  it.each([
    [undefined, 1, 1],
    [{ statusCode: 404 }, 1, 0],
    [{ statusCode: 503 }, 2, 0],
  ])('ending one that answers %j leaves %d', async (failure, left, toasts) => {
    request.mockResolvedValueOnce({ sessions: [here, phone] })
    if (failure) request.mockRejectedValueOnce(failure)
    const w = await open(AccountSessions)
    await w.find('li button').trigger('click')
    await flushPromises()
    expect(request).toHaveBeenLastCalledWith('/api/account/sessions/b', { method: 'DELETE' })
    expect(w.findAll('li')).toHaveLength(left)
    expect(toast.success).toHaveBeenCalledTimes(toasts)
    expect(w.text().includes('account.sessions.endError')).toBe(left === 2)
  })

  it('asks before signing out everywhere else, and then says this is the only one', async () => {
    request.mockResolvedValue({ sessions: [here, phone] })
    const w = await open(AccountSessions)
    await w.findAll('button').at(-1)!.trigger('click')
    expect(request).toHaveBeenCalledTimes(1)
    await w.find('a').trigger('click')
    await flushPromises()
    expect(request).toHaveBeenLastCalledWith('/api/account/sessions', { method: 'DELETE' })
    expect(w.text()).toContain('account.sessions.onlyHere')
  })

  it('a list that cannot be read is an error, not "only here"', async () => {
    request.mockRejectedValue(new Error('no'))
    const text = (await open(AccountSessions)).text()
    expect(text).toContain('account.sessions.loadError')
    expect(text).not.toContain('account.sessions.onlyHere')
  })
})

describe('AccountDeleteSection', () => {
  async function submit(password?: string) {
    const w = await open(AccountDeleteSection)
    await w.find('button').trigger('click')
    if (password) await w.find('input').setValue(password)
    await w.find('a').trigger('click')
    await flushPromises()
    return w
  }

  it('sends the password and ends on the sign-in page, which says so', async () => {
    await submit('i-love-rock-n-roll')
    expect(deleteUser).toHaveBeenCalledWith({ password: 'i-love-rock-n-roll' })
    expect(navigateTo).toHaveBeenCalledWith({ path: '/login', query: { deleted: 'success' } })
  })

  it('a wrong password stays on the page', async () => {
    deleteUser.mockResolvedValue({ error: { data: { code: 'wrong_password' } } })
    expect((await submit('nope')).text()).toContain('auth.login.errors.wrong_password')
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('company sign-in: no password, and it says that the company account stays', async () => {
    managedByIdp.value = true
    const w = await submit()
    expect(w.find('input').exists()).toBe(false)
    expect(w.text()).toContain('account.delete.bodyIdp')
    expect(deleteUser).toHaveBeenCalledWith({})
  })

  it('the only owner is told which team, and gets no button', async () => {
    guard.mockResolvedValue({
      blocked: true,
      soleOwnerOrgs: [{ orgId: '1', orgName: 'Sort Sol', orgSlug: 'sort-sol' }],
    })
    const w = await open(AccountDeleteSection)
    expect(w.text()).toContain('Sort Sol')
    expect(w.find('button').exists()).toBe(false)
  })

  it('asks again when the session comes after the page', async () => {
    const late = ref<object>({ data: null })
    session.current = late
    const w = await open(AccountDeleteSection)
    expect(guard).not.toHaveBeenCalled()
    guard.mockImplementation(async (id) => ({
      blocked: id === 'joan',
      soleOwnerOrgs: [{ orgId: '1', orgName: 'Sort Sol', orgSlug: 'sort-sol' }],
    }))
    late.value = joan
    await flushPromises()
    expect(w.text()).toContain('Sort Sol')
    expect(w.find('button').exists()).toBe(false)
  })
})

describe('AccountDataExport', () => {
  it('says when a new file can be made', async () => {
    const retryAt = new Date(Date.now() + 50 * 60_000 - 1000).toISOString()
    request.mockRejectedValue({ data: { data: { code: 'export_too_soon', retryAt } } })
    const w = await open(AccountDataExport)
    await w.find('button').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('account.privacy.exportTooSoon{"minutes":50}')
  })
})
