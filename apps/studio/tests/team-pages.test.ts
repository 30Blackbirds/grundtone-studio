// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { Suspense, h, reactive, ref, type Component } from 'vue'
import PendingInvitations from '../components/PendingInvitations.vue'
import PersonReach from '../components/PersonReach.vue'
import { usePendingInvitations } from '../composables/usePendingInvitations'
import { AUDIT_ACTIONS } from '../utils/audit-actions'
import { auditActionKey } from '../utils/audit-action-label'
import { uiStubs } from './helpers/ui-stubs'

const auth = vi.hoisted(() => ({
  listMembers: vi.fn(),
  listInvitations: vi.fn(),
  cancelInvitation: vi.fn(),
  update: vi.fn(),
}))
const writes = vi.hoisted(() => ({
  delete: vi.fn(),
  rename: vi.fn(),
  setClientRole: vi.fn(),
  removeFromClient: vi.fn(),
  setBrandRole: vi.fn(),
  removeFromBrand: vi.fn(),
  updateMemberRole: vi.fn(),
  removeMember: vi.fn(),
  inviteMember: vi.fn(),
  transferOwnership: vi.fn(),
}))
vi.mock('~~/lib/auth-client', () => ({
  organization: auth,
  useSession: () => ({ value: { data: { user: { id: 'u2' } } } }),
}))
vi.mock('~~/lib/org-writes', async (original) => ({
  ...(await original<typeof import('../lib/org-writes')>()),
  orgWrites: writes,
}))

const mode = ref('local')
const mayManage = ref(true)
const myRole = ref('owner')
const activeOrg = ref({ id: 'o1', name: 'Blackhearts', slug: 'blackhearts' })
const navigateTo = vi.fn()
const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() }
const request = vi.fn()
const push = vi.fn()

vi.stubGlobal('$fetch', (...args: unknown[]) => request(...args))
vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('auditActionKey', auditActionKey)
vi.stubGlobal('useRoute', () =>
  reactive({ params: { slug: 'blackhearts', userId: 'u2', projectSlug: 'shop' }, query: {} }),
)
vi.stubGlobal('useRouter', () => ({ push, replace: vi.fn() }))
vi.stubGlobal('navigateTo', navigateTo)
vi.stubGlobal('useToast', () => toast)
vi.stubGlobal('usePendingInvitations', usePendingInvitations)
vi.stubGlobal('useInviteToast', () => vi.fn())
vi.stubGlobal('useAuthMode', () => mode)
vi.stubGlobal('useRequestHeaders', () => ({}))
const refreshOrgs = vi.fn()
vi.stubGlobal('useOrgContext', () => ({
  activeOrg,
  role: myRole,
  isOwner: mayManage,
  canManageOrgMembers: mayManage,
  refreshActiveMember: vi.fn(),
  refreshOrgs,
}))
vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
  te: () => true,
  locale: ref('en'),
}))
vi.stubGlobal('useAsyncData', async (_key: unknown, fn: () => Promise<unknown>) => {
  const data = ref<unknown>(null)
  const error = ref<unknown>(null)
  const refresh = async () => {
    error.value = null
    data.value = await fn().catch((err) => {
      error.value = err
      return null
    })
  }
  await refresh()
  return { data, error, refresh }
})

async function open(page: Component, props: object = {}) {
  const w = mount(
    { render: () => h(Suspense, null, { default: () => h(page, props) }) },
    {
      global: {
        components: {
          ...uiStubs,
          PendingInvitations,
          PersonReach,
          InviteMemberModal: { template: '<i />' },
          PageBackLink: { template: '<i />' },
        },
      },
    },
  )
  await flushPromises()
  const press = async (label: string) => {
    await w
      .findAll('button')
      .find((b) => b.text().startsWith(label))!
      .trigger('click')
    await flushPromises()
  }
  const field = (label: string) =>
    w
      .findAllComponents({ name: 'GTInput' })
      .concat(w.findAllComponents({ name: 'GTSelect' }))
      .concat(w.findAllComponents({ name: 'GTRadioGroup' }))
      .find((f) => String(f.props('label')).startsWith(label))!
  return { w, press, field }
}

enableAutoUnmount(afterEach)

const person = (id: string, name: string, role: string | null, more: object = {}) => ({
  userId: id,
  memberId: `m-${id}`,
  name,
  email: `${id}@example.com`,
  role,
  disabled: false,
  fromCompany: false,
  joinedAt: '2026-12-01T00:00:00.000Z',
  clients: [],
  brands: [],
  ...more,
})
const joan = person('u1', 'Joan Jett', 'owner')
const lita = person('u2', 'Lita Ford', null, {
  clients: [{ id: 'c1', name: 'Goo', role: 'editor' }],
  brands: [{ id: 'b1', name: 'Dirty', role: 'viewer' }],
})
const cherie = {
  id: 'i1',
  email: 'cherie@example.com',
  role: 'viewer',
  createdAt: new Date().toISOString(),
  expiresAt: new Date().toISOString(),
}
const peoplePage = (more: object = {}) => ({
  people: [joan, lita],
  total: 2,
  page: 1,
  pageSize: 50,
  invitations: [],
  rolesRenamed: false,
  canGiveReach: true,
  ...more,
})

beforeEach(() => {
  vi.clearAllMocks()
  mode.value = 'local'
  mayManage.value = true
  myRole.value = 'owner'
  auth.listMembers.mockResolvedValue({
    data: { members: [{ userId: 'u1', user: { name: 'Joan Jett', email: 'joan@example.com' } }] },
  })
  auth.listInvitations.mockResolvedValue({ data: [] })
  for (const write of Object.values(writes)) write.mockResolvedValue({ data: {}, error: null })
  request.mockResolvedValue([])
})

describe('settings', () => {
  const page = async () => (await import('../pages/orgs/[slug]/settings.vue')).default

  it('saves the name; the address cannot be changed where Studio keeps the team', async () => {
    const { w, field } = await open(await page())
    expect(w.text()).not.toContain('orgSettings.slugLabel')
    field('orgSettings.nameLabel').vm.$emit('update:modelValue', 'The Runaways')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(writes.rename).toHaveBeenCalledExactlyOnceWith('o1', 'The Runaways')
    expect(refreshOrgs).toHaveBeenCalled()
    expect(auth.update).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledWith('orgSettings.saved')
  })

  it('saves the name with the separate sign-in service', async () => {
    mode.value = 'better-auth'
    auth.update.mockResolvedValue({ error: null })
    const { w, field } = await open(await page())
    field('orgSettings.nameLabel').vm.$emit('update:modelValue', 'The Runaways')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(auth.update).toHaveBeenCalledWith({
      organizationId: 'o1',
      data: { name: 'The Runaways', slug: 'blackhearts' },
    })
    expect(toast.success).toHaveBeenCalledWith('orgSettings.saved')
  })

  it('deletes the team only when its address is typed', async () => {
    const { w, press, field } = await open(await page())
    await press('orgSettings.deleteSubmit')
    const confirm = () => w.find('[data-confirm]')
    expect(confirm().attributes('disabled')).toBeDefined()
    field('orgSettings.deleteConfirm').vm.$emit('update:modelValue', 'blackhearts')
    await flushPromises()
    await confirm().trigger('click')
    await flushPromises()
    expect(writes.delete).toHaveBeenCalledWith('o1')
    expect(navigateTo).toHaveBeenCalledWith('/dashboard')
  })

  it('others than owners are told who can open the page', async () => {
    mayManage.value = false
    const { w } = await open(await page())
    expect(w.text()).toContain('orgSettings.restrictedHeading')
    expect(w.text()).not.toContain('orgSettings.nameHeading')
  })
})

describe('activity', () => {
  const page = async () => (await import('../pages/orgs/[slug]/audit.vue')).default
  const row = {
    id: 'a1',
    actorUserId: 'u1',
    actorEmail: 'joan@example.com',
    action: 'member.role_changed',
    targetLabel: 'lita@example.com',
    before: { role: 'viewer' },
    after: { role: 'editor' },
    ipAddress: '192.0.2.7',
    createdAt: new Date().toISOString(),
    actorKey: null,
  }
  const answer = (items: unknown[]) =>
    request.mockResolvedValue({ items, nextBefore: null, nextBeforeId: null })

  it('shows who did what to whom, what changed, and from where', async () => {
    answer([row])
    const { w } = await open(await page())
    const text = w.find('table tr').text()
    for (const part of ['Today', 'Joan Jett', 'viewer → editor', '192.0.2.7']) {
      expect(text).toContain(part)
    }
  })

  it('has every action there is as a filter', async () => {
    answer([row])
    const { field } = await open(await page())
    const values = field('audit.filterByAction')
      .props('options')
      .map((o: { value: string }) => o.value)
    expect(values[0]).toBe('all')
    expect(values.slice(1).sort()).toEqual([...AUDIT_ACTIONS].sort())
  })

  it('tells an empty log from a filter that fits nothing, and can clear the filter', async () => {
    answer([])
    const { w, press, field } = await open(await page())
    expect(w.text()).toContain('audit.emptyBody')
    field('audit.filterByAction').vm.$emit('update:modelValue', 'account.deleted')
    await flushPromises()
    expect(request.mock.lastCall![0]).toContain('action=account.deleted')
    expect(w.text()).toContain('audit.noMatchesBody')
    await press('audit.clear')
    expect(request.mock.lastCall![0]).not.toContain('action=')
    expect(w.text()).toContain('audit.emptyBody')
  })

  it('asks for nothing when the person may not see it', async () => {
    mayManage.value = false
    const { w } = await open(await page())
    expect(w.text()).toContain('audit.restrictedHeading')
    expect(request).not.toHaveBeenCalled()
  })
})

describe('people', () => {
  const list = async () => (await import('../pages/orgs/[slug]/members/index.vue')).default
  const links = (w: Awaited<ReturnType<typeof open>>['w']) =>
    w.findAll('table a').map((a) => a.attributes('href'))

  it('lists everyone with what they can reach; an owner can open all of them', async () => {
    request.mockResolvedValue(peoplePage())
    const { w } = await open(await list())
    const reach = w.findAll('[data-col="reach"]').map((c) => c.text())
    expect(reach).toEqual(['members.wholeTeam', 'Goo, Dirty'])
    expect(links(w)).toEqual(['/orgs/blackhearts/members/u1', '/orgs/blackhearts/members/u2'])
    expect(w.text()).not.toContain('members.threeRoles.title')
  })

  it('lets others open only themselves', async () => {
    mayManage.value = false
    request.mockResolvedValue(peoplePage({ invitations: null }))
    const { w } = await open(await list())
    expect(links(w)).toEqual(['/orgs/blackhearts/members/u2'])
    expect(auth.listInvitations).not.toHaveBeenCalled()
  })

  it('does not show an empty team when the list did not come', async () => {
    request.mockRejectedValue(new Error('down'))
    const { w } = await open(await list())
    expect(w.text()).toContain('members.loadFailed')
    expect(w.find('table').exists()).toBe(false)
  })

  it('says who may see it to someone with only a client or a brand', async () => {
    request.mockRejectedValue(Object.assign(new Error('no'), { statusCode: 403 }))
    const { w } = await open(await list())
    expect(w.text()).toContain('members.onlyTeam')
    expect(w.text()).not.toContain('members.loadFailed')
  })

  it('tells an owner once that the roles have new names', async () => {
    request.mockResolvedValue(peoplePage({ rolesRenamed: true }))
    expect((await open(await list())).w.text()).toContain('members.threeRoles.title')
  })

  it('withdraws an invitation only after a yes', async () => {
    request.mockResolvedValue(peoplePage({ invitations: [cherie] }))
    auth.cancelInvitation.mockResolvedValue({ data: {}, error: null })
    const { w, press } = await open(await list())
    await press('members.cancelInvite')
    expect(auth.cancelInvitation).not.toHaveBeenCalled()
    await w.find('[data-confirm]').trigger('click')
    expect(auth.cancelInvitation).toHaveBeenCalledWith({ invitationId: 'i1' })
  })

  it('has the invitations of the separate sign-in service, by the new names', async () => {
    mode.value = 'better-auth'
    request.mockResolvedValue(peoplePage({ invitations: null }))
    auth.listInvitations.mockResolvedValue({
      data: [
        { ...cherie, role: 'admin', status: 'pending' },
        { ...cherie, id: 'i2', email: 'old@example.com', status: 'canceled' },
      ],
    })
    const text = (await open(await list())).w.findAll('table')[1]!.text()
    expect(text).toContain('members.roles.editor')
    expect(text).not.toContain('old@example.com')
  })
})

describe('one person', () => {
  const one = async () => (await import('../pages/orgs/[slug]/members/[userId].vue')).default
  const detail = (more: object = {}) => ({
    ...person('u2', 'Lita Ford', 'viewer'),
    liveKeys: [],
    canGiveReach: true,
    ...more,
  })
  const show = async (more: object = {}) => {
    request.mockImplementation(async (url: string) =>
      url === '/api/brands'
        ? { clients: [{ id: 'c1', name: 'Goo' }], brands: [{ id: 'b1', name: 'Dirty' }] }
        : detail(more),
    )
    return open(await one())
  }
  const choose = async (page: Awaited<ReturnType<typeof show>>, role: string) => {
    page.field('memberDetail.chooseRole').vm.$emit('update:modelValue', role)
    await flushPromises()
    await page.w.find('form').trigger('submit')
    await flushPromises()
  }

  it('saves another role, and says so', async () => {
    await choose(await show(), 'editor')
    expect(writes.updateMemberRole).toHaveBeenCalledWith('o1', 'm-u2', 'editor')
    expect(toast.success).toHaveBeenCalledWith('toasts.roleChanged')
  })

  it('🔴 makes someone an owner only after a yes', async () => {
    const page = await show()
    await choose(page, 'owner')
    expect(writes.updateMemberRole).not.toHaveBeenCalled()
    await page.w.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(writes.updateMemberRole).toHaveBeenCalledWith('o1', 'm-u2', 'owner')
  })

  it('can take the whole team away only when something is left', async () => {
    const none = (page: Awaited<ReturnType<typeof show>>) =>
      page
        .field('memberDetail.chooseRole')
        .props('options')
        .find((o: { value: string }) => o.value === '')
    expect(none(await show())).toMatchObject({ disabled: true })
    const page = await show({ clients: [{ id: 'c1', name: 'Goo', role: 'editor' }] })
    expect(none(page)).toMatchObject({ disabled: false })
    await choose(page, '')
    expect(writes.updateMemberRole).toHaveBeenCalledWith('o1', 'm-u2', null)
    expect(none(await show({ canGiveReach: false }))).toBeUndefined()
  })

  it('gives a client and a brand, and takes a client away after a yes', async () => {
    const page = await show({ clients: [{ id: 'c9', name: 'Bleach', role: 'viewer' }] })
    const forms = () => page.w.findAll('form.add-line')
    page.field('memberDetail.addClient').vm.$emit('update:modelValue', 'c1')
    page.field('memberDetail.addBrand').vm.$emit('update:modelValue', 'b1')
    await flushPromises()
    for (const form of forms()) {
      await form.trigger('submit')
      await flushPromises()
    }
    expect(writes.setClientRole).toHaveBeenCalledWith('o1', 'c1', 'u2', 'editor')
    expect(writes.setBrandRole).toHaveBeenCalledWith('b1', 'u2', 'editor')
    await page.press('projectMembers.remove')
    expect(writes.removeFromClient).not.toHaveBeenCalled()
    await page.w.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(writes.removeFromClient).toHaveBeenCalledWith('o1', 'c9', 'u2')
  })

  it('shows others what they reach, with nothing to change', async () => {
    mayManage.value = false
    const { w } = await show({
      brands: [{ id: 'b1', name: 'Dirty', role: 'viewer', source: 'team', own: null }],
    })
    expect(w.text()).toContain('Dirty')
    expect(w.find('form').exists()).toBe(false)
    expect(w.find('button').exists()).toBe(false)
    expect(request.mock.calls.map(([url]) => url)).not.toContain('/api/brands')
  })

  it('names the keys that go on working, and stays when removing fails', async () => {
    writes.removeMember.mockResolvedValue({ error: {} })
    const { w, press } = await show({
      liveKeys: [{ id: 'k1', name: 'Website', prefix: 'pk_live_1', brandName: 'Dirty' }],
    })
    await press('memberDetail.removeAction')
    expect(w.find('[role="alertdialog"]').text()).toContain('pk_live_1')
    await w.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(w.find('[role="alertdialog"]').text()).toContain('memberDetail.removeError')
    expect(push).not.toHaveBeenCalled()
  })
})

describe('people with access to a brand', () => {
  const page = async () => (await import('../components/ProjectMembersManager.vue')).default
  const on = (id: string, name: string, role: string, source: string, own: string | null) => ({
    userId: id,
    name,
    email: `${id}@example.com`,
    disabled: false,
    role,
    source,
    own,
  })
  const answer = {
    people: [
      on('u1', 'Joan Jett', 'owner', 'team', null),
      on('u3', 'Kim Fowley', 'editor', 'client', null),
      on('u2', 'Lita Ford', 'editor', 'brand', 'editor'),
    ],
    pending: [cherie],
  }
  const props = { projectId: 'p1', clientName: 'Goo', canManage: true }

  it('says where the access comes from, and changes only what was given here', async () => {
    request.mockResolvedValue(answer)
    const { w, press } = await open(await page(), props)
    const rows = w.find('table').findAll('tr')
    for (const [i, via, own] of [
      [0, 'projectMembers.viaTeam', false],
      [1, 'projectMembers.viaClient {"client":"Goo"}', false],
      [2, 'projectMembers.viaBrand', true],
    ] as const) {
      expect(rows[i]!.text()).toContain(via)
      expect(rows[i]!.find('button').exists()).toBe(own)
    }
    await press('projectMembers.remove')
    expect(writes.removeFromBrand).not.toHaveBeenCalled()
    await w.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(writes.removeFromBrand).toHaveBeenCalledWith('p1', 'u2')
  })

  it('withdraws an invitation only after a yes', async () => {
    request.mockResolvedValue(answer)
    const { w, press } = await open(await page(), props)
    await press('members.cancelInvite')
    const calls = () => request.mock.calls.filter(([, o]) => o?.method === 'DELETE')
    expect(calls()).toHaveLength(0)
    await w.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(calls().map(([url]) => url)).toEqual(['/api/projects/p1/invitations/i1'])
  })
})
