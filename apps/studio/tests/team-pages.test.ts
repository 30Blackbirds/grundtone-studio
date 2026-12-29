// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { Suspense, h, reactive, ref, type Component } from 'vue'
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
  updateMemberRole: vi.fn(),
  removeMember: vi.fn(),
  inviteMember: vi.fn(),
  transferOwnership: vi.fn(),
}))
vi.mock('~~/lib/auth-client', () => ({ organization: auth }))
vi.mock('~~/lib/org-writes', () => ({ orgWrites: writes }))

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
  reactive({ params: { slug: 'blackhearts', memberId: 'm2', projectSlug: 'shop' } }),
)
vi.stubGlobal('useRouter', () => ({ push, replace: vi.fn() }))
vi.stubGlobal('navigateTo', navigateTo)
vi.stubGlobal('useToast', () => toast)
vi.stubGlobal('useInviteToast', () => vi.fn())
vi.stubGlobal('useAuthMode', () => mode)
vi.stubGlobal('useRequestHeaders', () => ({}))
vi.stubGlobal('useOrgContext', () => ({
  activeOrg,
  role: myRole,
  isOwner: ref(myRole.value === 'owner'),
  canManageOrgMembers: mayManage,
  refreshActiveMember: vi.fn(),
}))
vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
  te: () => true,
  locale: ref('en'),
}))
vi.stubGlobal('useAsyncData', async (_key: unknown, fn: () => Promise<unknown>) => {
  const data = ref(await fn())
  return { data, refresh: async () => void (data.value = await fn()) }
})

async function open(page: Component, props: object = {}) {
  const w = mount(
    { render: () => h(Suspense, null, { default: () => h(page, props) }) },
    {
      global: {
        components: {
          ...uiStubs,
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

const people = [
  { id: 'm1', userId: 'u1', role: 'owner', user: { name: 'Joan Jett', email: 'joan@example.com' } },
  {
    id: 'm2',
    userId: 'u2',
    role: 'member',
    user: { name: 'Lita Ford', email: 'lita@example.com' },
  },
]

beforeEach(() => {
  vi.clearAllMocks()
  mode.value = 'local'
  mayManage.value = true
  myRole.value = 'owner'
  auth.listMembers.mockResolvedValue({ data: { members: people } })
  auth.listInvitations.mockResolvedValue({ data: [] })
  for (const write of Object.values(writes)) write.mockResolvedValue({ data: {}, error: null })
  request.mockResolvedValue([])
})

describe('settings', () => {
  const page = async () => (await import('../pages/orgs/[slug]/settings.vue')).default

  it('has no name field where saving it would always fail', async () => {
    const { w } = await open(await page())
    expect(w.find('form').exists()).toBe(false)
    expect(w.text()).toContain('Blackhearts')
    expect(w.text()).toContain('orgSettings.renameLater')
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

  it('only owners can delete, and others are told who can open the page', async () => {
    myRole.value = 'manager'
    expect((await open(await page())).w.text()).not.toContain('orgSettings.deleteTitle')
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
    before: { role: 'member' },
    after: { role: 'admin' },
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
    for (const part of ['Today', 'Joan Jett', 'member → admin', '192.0.2.7']) {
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
  const one = async () => (await import('../pages/orgs/[slug]/members/[memberId].vue')).default

  it('lists everyone, with a link to role and access for those who may change it', async () => {
    const { w } = await open(await list())
    expect(w.findAll('table tr')).toHaveLength(2)
    expect(w.findAll('table a').map((a) => a.attributes('href'))).toEqual([
      '/orgs/blackhearts/members/m1',
      '/orgs/blackhearts/members/m2',
    ])
    mayManage.value = false
    expect((await open(await list())).w.find('table a').exists()).toBe(false)
  })

  it('withdraws an invitation only after a yes', async () => {
    auth.listInvitations.mockResolvedValue({
      data: [
        {
          id: 'i1',
          email: 'cherie@example.com',
          role: 'member',
          status: 'pending',
          expiresAt: new Date(),
        },
      ],
    })
    const { w, press } = await open(await list())
    await press('members.cancelInvite')
    expect(auth.cancelInvitation).not.toHaveBeenCalled()
    await w.find('[data-confirm]').trigger('click')
    expect(auth.cancelInvitation).toHaveBeenCalledWith({ invitationId: 'i1' })
  })

  it('saves another role, and says so', async () => {
    const { w, field } = await open(await one())
    field('memberDetail.chooseRole').vm.$emit('update:modelValue', 'admin')
    await flushPromises()
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(writes.updateMemberRole).toHaveBeenCalledWith('o1', 'm2', 'admin')
    expect(toast.success).toHaveBeenCalledWith('toasts.roleChanged')
  })

  it('a manager cannot choose a role as high as their own', async () => {
    myRole.value = 'manager'
    const { field } = await open(await one())
    const closed = field('memberDetail.chooseRole')
      .props('options')
      .filter((o: { disabled: boolean }) => o.disabled)
      .map((o: { value: string }) => o.value)
    expect(closed).toEqual(['manager'])
  })

  it('stays and says so when a person could not be removed', async () => {
    writes.removeMember.mockResolvedValue({ error: {} })
    const { w, press } = await open(await one())
    await press('memberDetail.removeAction')
    await w.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(w.find('[role="alertdialog"]').text()).toContain('memberDetail.removeError')
    expect(push).not.toHaveBeenCalled()
  })
})

describe('people with access to a brand', () => {
  const page = async () => (await import('../components/ProjectMembersManager.vue')).default
  const answer = {
    orgMembers: [
      { id: 'm1', userId: 'u1', role: 'owner', name: 'Joan Jett', email: 'joan@example.com' },
      { id: 'm3', userId: 'u3', role: 'billing', name: 'Kim Fowley', email: 'kim@example.com' },
    ],
    direct: [
      { id: 'd1', userId: 'u2', role: 'editor', name: 'Lita Ford', email: 'lita@example.com' },
    ],
    pending: [
      {
        id: 'i1',
        email: 'cherie@example.com',
        role: 'viewer',
        expiresAt: new Date().toISOString(),
      },
    ],
  }

  it('says where the access comes from, and leaves out those who have none', async () => {
    request.mockResolvedValue(answer)
    const { w } = await open(await page(), { projectId: 'p1', canManage: true })
    const rows = w.find('table').findAll('tr')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('projectMembers.viaTeam')
    expect(rows[0]!.find('button').exists()).toBe(false)
    expect(rows[1]!.text()).toContain('projectMembers.viaBrand')
    expect(rows[1]!.find('button').exists()).toBe(true)
  })

  it('withdraws an invitation only after a yes', async () => {
    request.mockResolvedValue(answer)
    const { w, press } = await open(await page(), { projectId: 'p1', canManage: true })
    await press('members.cancelInvite')
    const calls = () => request.mock.calls.filter(([, o]) => o?.method === 'DELETE')
    expect(calls()).toHaveLength(0)
    await w.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(calls().map(([url]) => url)).toEqual(['/api/projects/p1/invitations/i1'])
  })
})
