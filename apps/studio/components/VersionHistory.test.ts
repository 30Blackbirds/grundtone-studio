// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import VersionHistory from './VersionHistory.vue'
import TokenChangeList from './TokenChangeList.vue'
import { REDACTED_EMAIL } from '../lib/deleted-person'

const listMembers = vi.hoisted(() => vi.fn())
vi.mock('~~/lib/auth-client', () => ({ organization: { listMembers } }))
vi.stubGlobal('useOrgContext', () => ({ activeOrg: ref({ id: 'org-1' }) }))
vi.stubGlobal('navigateTo', vi.fn())

// Stub Nuxt auto-imports the SFC reaches for. useAsyncData mirrors Nuxt's
// shape: calls the fetcher once at setup time, exposes a reactive `data`
// ref and a refresh() that re-runs the fetcher. Safe to define after the SFC
// import — <script setup> doesn't evaluate until mount() runs.
const fetchMock = vi.fn()
vi.stubGlobal('$fetch', (...args: unknown[]) => fetchMock(...args))
vi.stubGlobal(
  'useAsyncData',
  async (_key: unknown, fn: () => unknown, opts?: { default?: () => unknown }) => {
    let value
    try {
      value = await fn()
    } catch {
      value = opts?.default ? opts.default() : null
    }
    const data = ref(value)
    const refresh = async () => {
      data.value = await fn()
    }
    return { data, refresh }
  },
)
vi.stubGlobal('useRequestHeaders', () => ({}))
vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
  te: () => true,
  locale: ref('en'),
}))

const GTButton = defineComponent({
  name: 'GTButton',
  props: ['variant', 'size', 'loading'],
  emits: ['click'],
  setup(props, { slots, emit }) {
    return () =>
      h(
        'button',
        {
          'data-test': 'gt-button',
          'data-loading': props.loading ? 'true' : 'false',
          onClick: () => emit('click'),
        },
        slots.default?.(),
      )
  },
})

const GTConfirmDialog = defineComponent({
  name: 'GTConfirmDialog',
  props: ['open', 'title', 'message', 'confirmLabel', 'cancelLabel', 'loading'],
  emits: ['update:open', 'confirm'],
  setup(props, { emit }) {
    return () =>
      props.open
        ? h('div', { 'data-test': 'dialog' }, [
            props.title,
            h('a', { 'data-test': 'confirm', onClick: () => emit('confirm') }),
            h('a', { 'data-test': 'cancel', onClick: () => emit('update:open', false) }),
          ])
        : null
  },
})
const GTEmptyState = defineComponent({
  props: ['title', 'text'],
  template: `<p data-test="empty">{{ title }} {{ text }}</p>`,
})
const GTSelect = defineComponent({
  name: 'GTSelect',
  props: ['modelValue', 'options', 'label'],
  emits: ['update:modelValue'],
  template: `<i />`,
})
const GTAlert = defineComponent({
  props: ['heading'],
  template: `<p role="alert">{{ heading }}</p>`,
})
const ToneBars = defineComponent({ props: ['color'], template: `<i />` })

const GTDetails = defineComponent({
  name: 'GTDetails',
  props: ['summary'],
  setup(props, { slots }) {
    return () =>
      h('details', { 'data-test': 'gt-details', 'data-summary': props.summary }, slots.default?.())
  },
})

const global = {
  components: {
    GTAlert,
    GTButton,
    GTConfirmDialog,
    GTDetails,
    GTEmptyState,
    GTSelect,
    ToneBars,
    TokenChangeList,
  },
  mocks: {
    $t: (k: string, params?: Record<string, unknown>) =>
      params ? `${k}(${JSON.stringify(params)})` : k,
  },
}

const PROJECT_ID = 'project-1'

function v(id: string, version: number, status: 'draft' | 'published', over: object = {}): unknown {
  return {
    id,
    version,
    status,
    publishedAt: status === 'published' ? '2026-05-20T12:00:00Z' : null,
    createdAt: '2026-05-19T08:00:00Z',
    tokensJson: {},
    ...over,
  }
}

// VersionHistory has top-level await in <script setup>, which makes Vue
// treat it as an async component. mount() doesn't wrap children in
// <Suspense> automatically, so we provide it here.
const Wrapper = defineComponent({
  components: { VersionHistory },
  props: {
    projectId: { type: String, required: true },
    canManage: { type: Boolean, default: false },
  },
  emits: ['activated'],
  template: `
    <Suspense>
      <VersionHistory
        :project-id="projectId"
        :can-manage="canManage"
        @activated="$emit('activated')"
      />
    </Suspense>`,
})

beforeEach(() => {
  fetchMock.mockReset()
  listMembers.mockReset().mockResolvedValue({
    data: { members: [{ userId: 'u2', user: { name: 'Joan Jett', email: 'joan@example.com' } }] },
  })
})

async function open(versions: unknown[], activeVersionId: string | null = null, canManage = true) {
  fetchMock.mockResolvedValueOnce({ versions, activeVersionId })
  const w = mount(Wrapper, { props: { projectId: PROJECT_ID, canManage }, global })
  await flushPromises()
  return w
}
const activateCalls = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/activate'))

describe('VersionHistory', () => {
  it('says why there are no versions, and that a draft is waiting', async () => {
    const w = await open([v('d1', 0, 'draft')])
    expect(w.find('[data-test="empty"]').text()).toContain('versions.emptyBody')
    expect(w.text()).toContain('versions.draftWaiting')
  })

  it('has one row for each version, and marks the live one instead of a button', async () => {
    const w = await open([v('p2', 2, 'published'), v('p1', 1, 'published')], 'p2')
    const rows = w.findAll('ol > li')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('versions.active')
    expect(rows[0]!.find('button').exists()).toBe(false)
    expect(rows[1]!.text()).not.toContain('versions.active')
    expect(rows[1]!.find('button').exists()).toBe(true)
  })

  it('has no buttons for people who may only look', async () => {
    const w = await open([v('p2', 2, 'published'), v('p1', 1, 'published')], 'p2', false)
    expect(w.findAll('button')).toHaveLength(0)
  })

  it.each([
    [{ publishedBy: 'u1', publishedByEmail: 'joan@example.com' }, 'joan@example.com'],
    [{ publishedBy: 'u1', publishedByEmail: REDACTED_EMAIL }, 'versions.formerMember'],
    [{ publishedBy: 'u2', publishedByEmail: 'joan@example.com' }, 'Joan Jett'],
    [{ publishedBy: 'machine:k1', publishedByEmail: null }, 'versions.byKey'],
    [
      { publishedBy: 'machine:k1', publishedByEmail: null, publishedByKey: 'sk_ab12…' },
      'versions.byKeyName {"key":"sk_ab12…"}',
    ],
  ])('says who published: %o', async (over, text) => {
    const w = await open([v('p1', 1, 'published', over)], 'p1')
    expect(w.find('ol > li').text()).toContain(text)
    expect(w.text()).not.toContain(REDACTED_EMAIL)
  })

  it('shows the address when the team cannot be read', async () => {
    listMembers.mockRejectedValue(new Error('403'))
    const over = { publishedBy: 'u2', publishedByEmail: 'joan@example.com' }
    const w = await open([v('p1', 1, 'published', over)], 'p1')
    expect(w.find('ol > li').text()).toContain('joan@example.com')
  })

  it('shows the note as it was written, or that there is none', async () => {
    const note = '<b>New</b> colour for spring'
    const w = await open([v('p2', 2, 'published', { note }), v('p1', 1, 'published')], 'p2')
    const rows = w.findAll('ol > li')
    expect(rows[0]!.text()).toContain(note)
    expect(rows[0]!.text()).not.toContain('versions.noNote')
    expect(rows[1]!.text()).toContain('versions.noNote')
  })

  it('says that text that is hard to read was accepted, only when it was', async () => {
    const w = await open(
      [v('p2', 2, 'published', { acceptedWarnings: [{}, {}] }), v('p1', 1, 'published')],
      'p2',
    )
    const rows = w.findAll('ol > li')
    expect(rows[0]!.text()).toContain('versions.accepted {"n":2}')
    expect(rows[1]!.text()).not.toContain('versions.accepted')
  })

  it('asks first, then makes the version live and says so to the page', async () => {
    const versions = [v('p2', 2, 'published'), v('p1', 1, 'published')]
    const w = await open(versions, 'p1')
    await w.find('ol button').trigger('click')
    expect(w.find('[data-test="dialog"]').exists()).toBe(true)
    expect(activateCalls()).toHaveLength(0)

    fetchMock.mockResolvedValueOnce({}).mockResolvedValueOnce({ versions, activeVersionId: 'p2' })
    await w.find('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(activateCalls()).toEqual([
      [`/api/projects/${PROJECT_ID}/activate`, { method: 'POST', body: { versionId: 'p2' } }],
    ])
    expect(w.emitted('activated')).toHaveLength(1)
    expect(w.find('[data-test="dialog"]').exists()).toBe(false)
  })

  it.each([
    [{ data: { data: { code: 'version_files_missing' } } }, 'errors.version_files_missing'],
    [new Error('500'), 'versions.activateError'],
  ])('says on the page that the version was not made live', async (error, text) => {
    const w = await open([v('p2', 2, 'published'), v('p1', 1, 'published')], 'p1')
    await w.find('ol button').trigger('click')
    fetchMock.mockRejectedValueOnce(error)
    await w.find('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(w.find('[role="alert"]').text()).toBe(text)
    expect(w.find('[data-test="dialog"]').exists()).toBe(false)
    expect(w.emitted('activated')).toBeUndefined()
  })

  it('does nothing when the question is cancelled', async () => {
    const w = await open([v('p2', 2, 'published'), v('p1', 1, 'published')], 'p1')
    await w.find('ol button').trigger('click')
    await w.find('[data-test="cancel"]').trigger('click')
    expect(w.find('[data-test="dialog"]').exists()).toBe(false)
    expect(activateCalls()).toHaveLength(0)
    expect(w.emitted('activated')).toBeUndefined()
  })

  it('lists what changed from the version before', async () => {
    const w = await open(
      [
        v('p2', 2, 'published', { tokensJson: { colors: { primary: '#004a94' } } }),
        v('p1', 1, 'published', { tokensJson: { colors: { primary: '#0059b3' } } }),
      ],
      'p2',
    )
    const folds = w.findAll('[data-test="gt-details"]')
    expect(folds).toHaveLength(2)
    expect(folds[0]!.attributes('data-summary')).toContain('versions.diffSummary')
    expect(folds[0]!.text()).toMatch(/#0059b3.*#004a94/)
    expect(folds[1]!.attributes('data-summary')).toContain('versions.diffFirst')
  })

  it('compares any two versions, and says when they are the same', async () => {
    const tokens = (primary: string) => ({ tokensJson: { colors: { primary } } })
    const w = await open(
      [
        v('p3', 3, 'published', tokens('#111111')),
        v('p2', 2, 'published', tokens('#222222')),
        v('p1', 1, 'published', tokens('#111111')),
      ],
      'p3',
    )
    const compare = () => w.find('section').text()
    expect(compare()).toMatch(/#222222.*#111111/)
    w.findAllComponents({ name: 'GTSelect' })[0]!.vm.$emit('update:modelValue', 'p1')
    await flushPromises()
    expect(compare()).toContain('versions.compareSame')
  })
})
