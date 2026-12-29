// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { Suspense, defineComponent, h, ref } from 'vue'
import ProjectPage from '../pages/orgs/[slug]/projects/[projectSlug].vue'

// The editor keeps its own copy of the tokens. An import and a go-back both
// change what the server holds, so the copy must follow, or the next save
// writes the old values back.

interface Config {
  draft: { id: string; version: number; tokens: Record<string, unknown> } | null
  active: { id: string; version: number; tokens: Record<string, unknown> } | null
  defaults: Record<string, unknown>
}

const colors = (primary: string) => ({ colors: { primary } })
let server: Config
const saved: unknown[] = []

vi.stubGlobal('$fetch', async (url: string, opts?: { method?: string; body?: unknown }) => {
  if (url === '/api/projects') return [{ id: 'p1', slug: 'main', name: 'Main' }]
  if (opts?.method === 'POST') {
    saved.push(opts.body)
    return {}
  }
  if (!server) throw new Error('offline')
  return structuredClone(server)
})
vi.stubGlobal('useAsyncData', async (_key: unknown, fn: () => Promise<unknown>) => {
  const data = ref(await fn())
  const error = ref<Error | null>(null)
  const refresh = async () => {
    try {
      data.value = await fn()
    } catch (e) {
      // Nuxt resets data to its default when a refresh fails.
      data.value = null
      error.value = e as Error
    }
  }
  return { data, error, refresh }
})
vi.stubGlobal('useAppConfig', () => ({ studio: {} }))
vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useRoute', () => ({ params: { slug: 'org', projectSlug: 'main' } }))
vi.stubGlobal('useRequestHeaders', () => ({}))
vi.stubGlobal('useProjectRole', () => ({ canEdit: ref(true), canManage: ref(true) }))

const slot = (name: string, props: string[] = []) =>
  defineComponent({
    name,
    props,
    setup:
      (_, { slots }) =>
      () =>
        h('div', slots.default?.()),
  })
const leaf = (name: string, props: string[], emits: string[] = []) =>
  defineComponent({ name, props, emits, setup: () => () => h('div') })

const GTButton = defineComponent({
  name: 'GTButton',
  setup:
    (_, { slots }) =>
    () =>
      h('button', slots.default?.()),
})
const GTModal = defineComponent({
  name: 'GTModal',
  props: ['open', 'title'],
  setup:
    (p, { slots }) =>
    () =>
      p.open ? h('div', slots.default?.()) : null,
})
const TokenEditor = leaf('TokenEditor', ['modelValue', 'mode'], ['update:modelValue'])
const VersionHistory = leaf('VersionHistory', ['projectId', 'canManage'], ['activated'])
const DtcgImport = leaf('DtcgImport', ['projectId', 'canEdit'], ['saved'])

// Components built from a list of names have no typed props.
const propsOf = (c: { props: () => unknown }) => c.props() as Record<string, unknown>

async function open() {
  const page = mount(
    { render: () => h(Suspense, null, { default: () => h(ProjectPage) }) },
    {
      global: {
        components: {
          GTButton,
          GTModal,
          TokenEditor,
          VersionHistory,
          DtcgImport,
          GTTabs: slot('GTTabs', ['tabs']),
          GTTabPanel: slot('GTTabPanel', ['id']),
          GTAlert: leaf('GTAlert', ['variant', 'heading']),
          GTBadge: slot('GTBadge'),
          GTDetails: slot('GTDetails'),
          ClientOnly: slot('ClientOnly'),
          TokenPreview: leaf('TokenPreview', ['tokens']),
          BrandAssetsSection: leaf('BrandAssetsSection', ['modelValue', 'projectId', 'canEdit']),
          ApiKeyManager: leaf('ApiKeyManager', ['projectId', 'canManage']),
          ProjectMembersManager: leaf('ProjectMembersManager', ['projectId', 'canManage']),
          DtcgExport: leaf('DtcgExport', ['projectId', 'hasDraft', 'hasActive', 'revision']),
        },
      },
    },
  )
  await flushPromises()
  const button = (label: string) => page.findAll('button').find((b) => b.text() === label)
  return {
    page,
    button,
    shown: () => propsOf(page.findComponent(TokenEditor)).modelValue,
    canGoBack: () => propsOf(page.findComponent(VersionHistory)).canManage,
    edit: (tokens: unknown) =>
      page.findComponent(TokenEditor).vm.$emit('update:modelValue', tokens),
    alerts: () => page.findAllComponents({ name: 'GTAlert' }).map((a) => a.props('heading')),
  }
}

beforeEach(() => {
  saved.length = 0
  server = {
    draft: null,
    active: { id: 'v1', version: 1, tokens: colors('#111111') },
    defaults: {},
  }
})

describe('after an import', () => {
  it('shows the imported values, and the next save keeps them', async () => {
    const { page, button, shown, edit } = await open()
    await button('dtcgImport.action')!.trigger('click')
    server.draft = { id: 'd2', version: 2, tokens: colors('#222222') }
    page.findComponent(DtcgImport).vm.$emit('saved', 2)
    await flushPromises()

    expect(shown()).toEqual(colors('#222222'))
    expect(button('project.saveDraft')).toBeUndefined()

    edit({ ...(shown() as object), spacing: { md: '20px' } })
    await flushPromises()
    await button('project.saveDraft')!.trigger('click')
    expect(saved).toEqual([{ ...colors('#222222'), spacing: { md: '20px' } }])
  })

  it('keeps the values on screen and says so when they cannot be read again', async () => {
    const { page, button, shown, alerts } = await open()
    await button('dtcgImport.action')!.trigger('click')
    server = null as never
    page.findComponent(DtcgImport).vm.$emit('saved', 2)
    await flushPromises()
    expect(shown()).toEqual(colors('#111111'))
    expect(alerts()).toContain('project.reloadFailed')
  })
})

describe('after a go-back', () => {
  it('shows the version that is active now', async () => {
    const { page, shown } = await open()
    server.active = { id: 'v0', version: 0, tokens: colors('#000000') }
    page.findComponent(VersionHistory).vm.$emit('activated')
    await flushPromises()
    expect(shown()).toEqual(colors('#000000'))
  })

  it('stays on the saved draft when there is one', async () => {
    server.draft = { id: 'd2', version: 2, tokens: colors('#222222') }
    const { page, shown } = await open()
    server.active = { id: 'v0', version: 0, tokens: colors('#000000') }
    page.findComponent(VersionHistory).vm.$emit('activated')
    await flushPromises()
    expect(shown()).toEqual(colors('#222222'))
  })
})

describe('with unsaved changes', () => {
  it('asks to save or discard first, so neither action can drop them', async () => {
    const { page, button, edit, alerts, canGoBack } = await open()
    expect(canGoBack()).toBe(true)
    edit(colors('#333333'))
    await flushPromises()
    await button('dtcgImport.action')!.trigger('click')

    expect(page.findComponent(DtcgImport).exists()).toBe(false)
    expect(canGoBack()).toBe(false)
    expect(alerts().filter((a) => a === 'project.unsavedFirst')).toHaveLength(2)

    await button('project.discard')!.trigger('click')
    expect(page.findComponent(DtcgImport).exists()).toBe(true)
    expect(canGoBack()).toBe(true)
  })
})

describe('the tabs', () => {
  it('has one panel for each tab, in the same order', async () => {
    const { page } = await open()
    const tabs = propsOf(page.findComponent({ name: 'GTTabs' })).tabs as { id: string }[]
    const panels = page.findAllComponents({ name: 'GTTabPanel' }).map((p) => p.props('id'))
    expect(tabs.map((t) => t.id)).toEqual(['tokens', 'apiKeys', 'versions', 'members'])
    expect(panels).toEqual(tabs.map((t) => t.id))
  })
})
