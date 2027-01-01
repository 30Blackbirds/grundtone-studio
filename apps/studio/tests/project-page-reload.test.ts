// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { Suspense, defineComponent, h, reactive, ref } from 'vue'
import { finishTheme, setHandSet, setSeeds, type StoredTheme } from '../utils/theme-source'
import ProjectPage from '../pages/orgs/[slug]/projects/[projectSlug]/[part].vue'

// The editor keeps its own copy of the tokens. An import and a go-back both
// change what the server holds, so the copy must follow, or the next save
// writes the old values back.

interface Version {
  id: string
  version: number
  tokens: Record<string, unknown>
  seeds: object | null
  overrides?: object
}
interface Config {
  draft: Version | null
  active: Version | null
  defaults: Record<string, unknown>
}

const colors = (primary: string) => ({ colors: { primary } })
let server: Config
let brandName: string
let projectsError: Error | null = null
const saved: unknown[] = []
let saveFails = false
const deleted: string[] = []
let deleteFails: string | null = null

vi.stubGlobal('$fetch', async (url: string, opts?: { method?: string; body?: unknown }) => {
  if (url === '/api/projects' && projectsError) throw projectsError
  if (url === '/api/projects') return [{ id: 'p1', slug: 'main', name: brandName }]
  if (opts?.method === 'DELETE') {
    deleted.push(url)
    if (deleteFails) throw { data: { data: { code: deleteFails } } }
    server.draft = null
    return null
  }
  if (opts?.method === 'POST') {
    if (saveFails && url.endsWith('/config')) throw new Error('[POST] 500 Server Error')
    saved.push(opts.body)
    return {}
  }
  if (!server) throw new Error('offline')
  return structuredClone(server)
})
vi.stubGlobal('useAsyncData', async (_key: unknown, fn: () => Promise<unknown>) => {
  const data = ref<unknown>(null)
  const error = ref<Error | null>(null)
  try {
    data.value = await fn()
  } catch (e) {
    error.value = e as Error
  }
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
vi.stubGlobal('useHead', () => {})
const goingTo: string[] = []
vi.stubGlobal('navigateTo', (to: string) => void goingTo.push(to))
const route = reactive({
  params: { slug: 'org', projectSlug: 'main', part: 'theme' },
  query: {} as Record<string, string>,
})
vi.stubGlobal('useRoute', () => route)
const goTo = async (part: string) => {
  route.params.part = part
  await flushPromises()
}
type Guard = (to: object, from: object) => boolean
let leaveGuard: Guard
vi.stubGlobal('onBeforeRouteLeave', (g: Guard) => (leaveGuard = g))
vi.stubGlobal('onBeforeRouteUpdate', () => {})
vi.stubGlobal('useRequestHeaders', () => ({}))
const role = ref<string | null>('owner')
const canEdit = ref(true)
const canManage = ref(true)
const canCreateProjects = ref(true)
const teamRole = ref<string | null>('owner')
vi.stubGlobal('useOrgContext', () => ({ canCreateProjects, role: teamRole }))
vi.stubGlobal('useProjectRole', () => ({ role, canEdit, canManage }))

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
const GTConfirmDialog = leaf(
  'GTConfirmDialog',
  ['open', 'title', 'message'],
  ['confirm', 'update:open'],
)
const PublishReview = leaf('PublishReview', ['live', 'draft'], ['published', 'reload'])
const TokenEditor = leaf('TokenEditor', ['modelValue', 'mode', 'showColor'], ['update:modelValue'])
const VersionHistory = leaf('VersionHistory', ['projectId', 'canManage'], ['activated'])
const DtcgImport = leaf('DtcgImport', ['projectId', 'canEdit'], ['saved'])

// Components built from a list of names have no typed props.
const propsOf = (c: { props: () => unknown }) => c.props() as Record<string, unknown>

enableAutoUnmount(afterEach)

async function open() {
  const page = mount(
    { render: () => h(Suspense, null, { default: () => h(ProjectPage) }) },
    {
      global: {
        components: {
          GTButton,
          GTModal,
          GTConfirmDialog,
          PublishReview,
          TokenEditor,
          VersionHistory,
          DtcgImport,
          NuxtLink: slot('NuxtLink', ['to']),
          PageBackLink: leaf('PageBackLink', ['to', 'label']),
          GTEmptyState: slot('GTEmptyState', ['title']),
          GTAlert: leaf('GTAlert', ['variant', 'heading']),
          GTBadge: slot('GTBadge'),
          GTDetails: slot('GTDetails'),
          ClientOnly: slot('ClientOnly'),
          BrandPreview: leaf('BrandPreview', ['tokens', 'mode', 'name', 'projectId']),
          BrandMenu: leaf(
            'BrandMenu',
            ['brand', 'team', 'unsaved', 'canCopy', 'canDelete'],
            ['renamed', 'copied', 'deleted'],
          ),
          BrandAssetsSection: leaf('BrandAssetsSection', ['modelValue', 'projectId', 'canEdit']),
          ApiKeyManager: leaf('ApiKeyManager', ['projectId', 'canManage', 'base', 'published']),
          TryDraft: leaf('TryDraft', ['base', 'hasDraft', 'unsaved', 'liveVersion']),
          ProjectMembersManager: leaf('ProjectMembersManager', ['projectId', 'canManage']),
          PostsAndBanners: leaf('PostsAndBanners', [
            'tokens',
            'seeds',
            'version',
            'hasDraft',
            'slug',
          ]),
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
    theme: () => propsOf(page.findComponent(TokenEditor)).modelValue as StoredTheme,
    shown: () => (propsOf(page.findComponent(TokenEditor)).modelValue as StoredTheme).tokens,
    canGoBack: () => propsOf(page.findComponent(VersionHistory)).canManage,
    edit: (tokens: unknown) =>
      page.findComponent(TokenEditor).vm.$emit('update:modelValue', { tokens, source: null }),
    choose: (theme: StoredTheme) =>
      page.findComponent(TokenEditor).vm.$emit('update:modelValue', theme),
    alerts: () => page.findAllComponents({ name: 'GTAlert' }).map((a) => a.props('heading')),
  }
}

beforeEach(() => {
  saved.length = 0
  goingTo.length = 0
  route.query = {}
  saveFails = false
  deleted.length = 0
  deleteFails = null
  Object.assign(route.params, { projectSlug: 'main', part: 'theme' })
  role.value = 'owner'
  canEdit.value = true
  canManage.value = true
  teamRole.value = 'owner'
  projectsError = null
  brandName = 'Main'
  server = {
    draft: null,
    active: { id: 'v1', version: 1, tokens: colors('#111111'), seeds: null },
    defaults: {},
  }
})

describe('the menu of the brand', () => {
  it('is only for people who can edit', async () => {
    canEdit.value = false
    const { page } = await open()
    expect(page.findComponent({ name: 'BrandMenu' }).exists()).toBe(false)
  })

  it('shows a new name at once, and keeps what is not saved', async () => {
    const { page, edit, shown } = await open()
    edit(colors('#333333'))
    brandName = 'Volbeat'
    page.findComponent({ name: 'BrandMenu' }).vm.$emit('renamed')
    await flushPromises()
    expect(page.find('h1').text()).toBe('Volbeat')
    expect(shown()).toEqual(colors('#333333'))
  })

  it('can only delete for people who manage the brand', async () => {
    canManage.value = false
    const { page } = await open()
    expect(page.findComponent({ name: 'BrandMenu' }).props('canDelete')).toBe(false)
  })

  it('can copy for people who may make brands in the team, and goes to the copy', async () => {
    const { page, edit } = await open()
    const menu = page.findComponent({ name: 'BrandMenu' })
    expect(menu.props()).toMatchObject({ canCopy: true, unsaved: false, team: 'org' })
    edit(colors('#333333'))
    canCreateProjects.value = false
    await flushPromises()
    expect(menu.props()).toMatchObject({ canCopy: false, unsaved: true })
    canCreateProjects.value = true
    menu.vm.$emit('copied', 'outlet')
    expect(goingTo).toEqual(['/orgs/org/projects/outlet/theme'])
  })

  it('goes to the list when the brand is deleted, and does not ask about changes', async () => {
    const { page, edit } = await open()
    edit(colors('#333333'))
    await flushPromises()
    const from = { name: 'brand', params: { slug: 'org', projectSlug: 'main' } }
    const to = { name: 'team', params: { slug: 'org' }, fullPath: '/orgs/org' }
    expect(leaveGuard(to, from)).toBe(false)
    page.findComponent({ name: 'BrandMenu' }).vm.$emit('deleted')
    await flushPromises()
    expect(goingTo).toEqual(['/orgs/org'])
    expect(leaveGuard(to, from)).toBe(true)
  })
})

describe('after an import', () => {
  it('shows the imported values, and the next save keeps them', async () => {
    const { page, button, shown, edit } = await open()
    await button('dtcgImport.action')!.trigger('click')
    server.draft = { id: 'd2', version: 2, tokens: colors('#222222'), seeds: null }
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
    server.active = { id: 'v0', version: 0, tokens: colors('#000000'), seeds: null }
    await goTo('versions')
    page.findComponent(VersionHistory).vm.$emit('activated')
    await goTo('theme')
    expect(shown()).toEqual(colors('#000000'))
  })

  it('stays on the saved draft when there is one', async () => {
    server.draft = { id: 'd2', version: 2, tokens: colors('#222222'), seeds: null }
    const { page, shown } = await open()
    server.active = { id: 'v0', version: 0, tokens: colors('#000000'), seeds: null }
    await goTo('versions')
    page.findComponent(VersionHistory).vm.$emit('activated')
    await goTo('theme')
    expect(shown()).toEqual(colors('#222222'))
  })
})

describe('with unsaved changes', () => {
  it('asks to save or discard first, so neither action can drop them', async () => {
    const { page, button, edit, alerts, canGoBack } = await open()
    await goTo('versions')
    expect(canGoBack()).toBe(true)
    await goTo('theme')
    edit(colors('#333333'))
    await flushPromises()
    await button('dtcgImport.action')!.trigger('click')
    expect(page.findComponent(DtcgImport).exists()).toBe(false)

    await goTo('versions')
    expect(canGoBack()).toBe(false)
    expect(alerts().filter((a) => a === 'project.unsavedFirst')).toHaveLength(2)

    await button('project.discard')!.trigger('click')
    expect(page.findComponent(DtcgImport).exists()).toBe(true)
    expect(canGoBack()).toBe(true)
  })

  it('saves them on the way to publishing', async () => {
    const { button, edit } = await open()
    edit(colors('#333333'))
    await flushPromises()
    await button('publish.open')!.trigger('click')
    await flushPromises()
    expect(saved).toEqual([colors('#333333')])
    expect(goingTo).toEqual(['/orgs/org/projects/main/publish'])
  })

  it('stays when they cannot be saved: what is published would be the draft from before', async () => {
    const { button, edit, alerts, shown } = await open()
    edit(colors('#333333'))
    await flushPromises()
    saveFails = true
    await button('publish.open')!.trigger('click')
    await flushPromises()
    expect(goingTo).toEqual([])
    expect(alerts()).toContain('project.saveFailed')
    expect(shown()).toEqual(colors('#333333'))
  })

  it('shows no comparison with the draft from before', async () => {
    const { page, edit, alerts } = await open()
    edit(colors('#333333'))
    await goTo('publish')
    expect(page.findComponent(PublishReview).exists()).toBe(false)
    expect(alerts()).toContain('project.unsavedFirst')
  })

  it('keeps them while another part of the brand is open', async () => {
    const { shown, edit } = await open()
    edit(colors('#333333'))
    await goTo('keys')
    await goTo('theme')
    expect(shown()).toEqual(colors('#333333'))
  })
})

describe('the page to publish from', () => {
  it('shows what is stored now, also when somebody else saved it', async () => {
    const { page, shown } = await open()
    server.draft = { id: 'd9', version: 2, tokens: colors('#999999'), seeds: null }
    await goTo('publish')
    expect(propsOf(page.findComponent(PublishReview)).draft).toMatchObject({ id: 'd9' })
    await goTo('theme')
    expect(shown()).toEqual(colors('#999999'))
  })

  it('has nothing left to publish afterwards', async () => {
    server.draft = { id: 'd2', version: 2, tokens: colors('#222222'), seeds: null }
    const { page, button } = await open()
    await goTo('publish')
    server.active = server.draft
    server.draft = null
    page.findComponent(PublishReview).vm.$emit('published')
    await goTo('theme')
    expect(button('publish.open')).toBeUndefined()
  })

  it('can point at one colour in the editor, in the right mode', async () => {
    route.query = { color: 'onPrimary', mode: 'dark' }
    const { page } = await open()
    expect(propsOf(page.findComponent(TokenEditor))).toMatchObject({
      showColor: 'onPrimary',
      mode: 'dark',
    })
  })

  it('ignores an address that names no colour', async () => {
    route.query = { color: "x'] *", mode: 'blue' }
    const { page } = await open()
    const props = propsOf(page.findComponent(TokenEditor))
    expect([props.showColor, props.mode]).toEqual([undefined, 'base'])
  })
})

describe('deleting the draft', () => {
  const ask = (page: ReturnType<typeof mount>) => page.findComponent(GTConfirmDialog)
  beforeEach(() => {
    server.draft = { id: 'd2', version: 2, tokens: colors('#222222'), seeds: null }
  })

  it('asks first, and then shows what is live', async () => {
    const { page, button, shown } = await open()
    await button('project.deleteDraft.action')!.trigger('click')
    expect(propsOf(ask(page)).open).toBe(true)
    expect(deleted).toEqual([])

    ask(page).vm.$emit('confirm')
    await flushPromises()
    expect(deleted).toEqual(['/api/projects/p1/config'])
    expect(shown()).toEqual(colors('#111111'))
    expect(button('project.deleteDraft.action')).toBeUndefined()
  })

  it('is fine when somebody was faster', async () => {
    const { page, shown, alerts } = await open()
    deleteFails = 'no_draft'
    server.draft = null
    ask(page).vm.$emit('confirm')
    await flushPromises()
    expect(shown()).toEqual(colors('#111111'))
    expect(alerts()).toEqual([])
  })

  it('keeps the draft on screen when it fails', async () => {
    const { page, shown, alerts } = await open()
    deleteFails = 'other'
    ask(page).vm.$emit('confirm')
    await flushPromises()
    expect(alerts()).toContain('project.deleteDraft.failed')
    expect(shown()).toEqual(colors('#222222'))
  })

  it('is not there with nothing live, or with changes that are not saved', async () => {
    const { button, edit } = await open()
    edit(colors('#333333'))
    await flushPromises()
    expect(button('project.deleteDraft.action')).toBeUndefined()
    server.active = null
    expect((await open()).button('project.deleteDraft.action')).toBeUndefined()
  })
})

describe('leaving the brand', () => {
  const at = (projectSlug: string, name = 'brand') => ({
    name,
    params: { slug: 'org', projectSlug },
    fullPath: `/orgs/org/projects/${projectSlug}/theme`,
  })
  const go = (to: object) => leaveGuard(to, at('main'))

  it('asks only when something is not saved, and not for a part of the brand', async () => {
    const { edit } = await open()
    expect(go(at('other'))).toBe(true)
    edit(colors('#333333'))
    await flushPromises()
    expect(go(at('main'))).toBe(true)
    expect(go(at('other'))).toBe(false)
    expect(go(at('main', 'people'))).toBe(false)
  })

  it('can stay, leave, or save and continue', async () => {
    const { button, edit } = await open()
    edit(colors('#333333'))
    await flushPromises()
    go(at('other'))
    await flushPromises()
    await button('project.leave.stay')!.trigger('click')
    expect(button('project.leave.stay')).toBeUndefined()
    expect(goingTo).toEqual([])

    go(at('other'))
    await flushPromises()
    await button('project.leave.discard')!.trigger('click')
    await flushPromises()
    expect([goingTo, saved]).toEqual([['/orgs/org/projects/other/theme'], []])

    go(at('other'))
    await flushPromises()
    await button('project.leave.save')!.trigger('click')
    await flushPromises()
    expect(saved).toEqual([colors('#333333')])
    expect(goingTo).toHaveLength(2)
  })

  it('stays when it cannot be saved', async () => {
    const { button, edit, alerts } = await open()
    edit(colors('#333333'))
    await flushPromises()
    saveFails = true
    go(at('other'))
    await flushPromises()
    await button('project.leave.save')!.trigger('click')
    await flushPromises()
    expect(goingTo).toEqual([])
    expect(alerts()).toContain('project.saveFailed')
  })

  it('asks before the tab is closed too', async () => {
    const { edit } = await open()
    const close = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    const before = close()
    edit(colors('#333333'))
    await flushPromises()
    expect([before, close()]).toEqual([false, true])
  })
})

describe('a theme made from brand colours', () => {
  const made = finishTheme({ seeds: { primary: '#0059b3' }, overrides: { light: {}, dark: {} } })
  beforeEach(() => {
    server.draft = { id: 'd2', version: 2, tokens: made.tokens, ...made.source! }
  })

  it('sends the choices and not the finished colours', async () => {
    const { button, theme, choose } = await open()
    choose(setSeeds(theme(), { primary: '#b3005a' }))
    await flushPromises()
    await button('project.saveDraft')!.trigger('click')
    expect(saved).toEqual([{ seeds: { primary: '#b3005a' }, overrides: { light: {}, dark: {} } }])
  })

  it('has nothing to save when a change is undone by hand', async () => {
    const { button, theme, choose } = await open()
    choose(setHandSet(theme(), 'light', { text: '#333333' }))
    await flushPromises()
    expect(button('project.saveDraft')).toBeDefined()
    choose(setHandSet(theme(), 'light', {}))
    await flushPromises()
    expect(button('project.saveDraft')).toBeUndefined()
  })

  it('has my colour again after "Discard changes"', async () => {
    const mine = setHandSet(made, 'light', { text: '#333333' })
    server.draft = { id: 'd2', version: 2, tokens: mine.tokens, ...mine.source! }
    const { button, theme, choose } = await open()
    choose(setHandSet(theme(), 'light', {}))
    await flushPromises()
    await button('project.discard')!.trigger('click')
    expect(theme().source?.overrides.light).toEqual({ text: '#333333' })
    expect(theme().tokens.colors?.text).toBe('#333333')
  })
})

describe('the parts', () => {
  const links = (page: ReturnType<typeof mount>) =>
    page.findAllComponents({ name: 'NuxtLink' }).map((l) => ({
      to: propsOf(l).to,
      current: l.attributes('aria-current'),
    }))

  it('each have their own address, and the menu marks the open one', async () => {
    const { page } = await open()
    await goTo('versions')
    expect(links(page)).toEqual(
      ['theme', 'versions', 'posts', 'keys', 'people'].map((id) => ({
        to: `/orgs/org/projects/main/${id}`,
        current: id === 'versions' ? 'page' : undefined,
      })),
    )
  })

  it('say who can see the keys, when this person may not', async () => {
    role.value = 'viewer'
    canEdit.value = false
    canManage.value = false
    const { page, alerts } = await open()
    for (const [part, name] of [
      ['keys', 'ApiKeyManager'],
      ['try', 'TryDraft'],
    ] as const) {
      await goTo(part)
      expect(alerts()).toEqual(['project.keysAdminOnly'])
      expect(page.findComponent({ name }).exists()).toBe(false)
    }
  })

  it('leads from a saved draft to trying it, and says what an app gets', async () => {
    server.draft = { ...server.active!, id: 'd1', version: 2 }
    const { page, button } = await open()
    expect(button('tryDraft.open')).toBeDefined()
    await goTo('try')
    expect(button('tryDraft.open')).toBeUndefined()
    expect(propsOf(page.findComponent({ name: 'TryDraft' }))).toEqual({
      base: '/orgs/org/projects/main',
      hasDraft: true,
      unsaved: false,
      liveVersion: server.active!.version,
    })
  })

  it('does not lead there without a draft', async () => {
    server.draft = null
    expect((await open()).button('tryDraft.open')).toBeUndefined()
  })

  it('has the keys for an editor, who is not told to handle all of them', async () => {
    role.value = 'editor'
    canManage.value = false
    const { page } = await open()
    await goTo('keys')
    expect(propsOf(page.findComponent({ name: 'ApiKeyManager' })).canManage).toBe(false)
  })
})

describe('posts and banners', () => {
  const posts = async (unsaved?: unknown) => {
    route.params.part = 'theme'
    const { page, edit } = await open()
    if (unsaved) edit(unsaved)
    await goTo('posts')
    return propsOf(page.findComponent({ name: 'PostsAndBanners' }))
  }

  it('use what is live, and not the draft or what is not saved', async () => {
    const live = { tokens: colors('#111111'), version: 1 }
    expect(await posts()).toMatchObject({ ...live, hasDraft: false })
    expect(await posts(colors('#333333'))).toMatchObject({ ...live, hasDraft: true })
    server.draft = { id: 'd', version: 2, tokens: colors('#222222'), seeds: null }
    expect(await posts()).toMatchObject({ ...live, hasDraft: true })
  })

  it('use the draft when nothing is live', async () => {
    server.active = null
    server.draft = { id: 'd', version: 2, tokens: colors('#222222'), seeds: null }
    expect(await posts()).toMatchObject({ tokens: colors('#222222'), version: null })
  })

  it('get a version someone else has published since', async () => {
    const { page } = await open()
    server.active = { id: 'v2', version: 2, tokens: colors('#444444'), seeds: null }
    await goTo('posts')
    expect(propsOf(page.findComponent({ name: 'PostsAndBanners' }))).toMatchObject({
      tokens: colors('#444444'),
      version: 2,
    })
  })

  it('are open to a person who can only look', async () => {
    canEdit.value = false
    canManage.value = false
    role.value = 'viewer'
    expect(await posts()).toMatchObject({ version: 1 })
  })
})

describe('a brand that cannot be shown', () => {
  const missing = (page: ReturnType<typeof mount>) =>
    page.findAllComponents({ name: 'GTEmptyState' }).map((e) => propsOf(e).title)

  it('is not found when the team has no such brand', async () => {
    route.params.projectSlug = 'gone'
    const { page } = await open()
    expect(missing(page)).toEqual(['project.notFound'])
  })

  it('is not found when the team is not mine', async () => {
    projectsError = Object.assign(new Error('no'), { statusCode: 404 })
    const { page } = await open()
    expect(missing(page)).toEqual(['project.notFound'])
  })

  it('says that loading failed when the server fails', async () => {
    projectsError = Object.assign(new Error('down'), { statusCode: 500 })
    const { page, alerts } = await open()
    expect(missing(page)).toEqual([])
    expect(alerts()).toEqual(['project.loadFailed'])
  })
})
