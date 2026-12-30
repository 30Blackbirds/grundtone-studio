// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Suspense, defineComponent, h, reactive, ref } from 'vue'
import type { BrandSummary, BrandsPayload } from '~~/server/lib/brands'
import Brands from '../pages/orgs/[slug]/index.vue'

// Every state a brand and the list can be in, as the person sees it. Texts are
// i18n keys here. The colours and the layout are not visible to this test.

let answer: BrandsPayload | Error
const navigateTo = vi.fn()
const replace = vi.fn()
const query: { client?: string } = reactive({})
const brand = (over: Partial<BrandSummary>): BrandSummary => ({
  id: over.slug ?? 'b',
  slug: 'shop',
  name: 'Sort Sol Shop',
  clientId: null,
  color: '#3b5bdb',
  live: { version: 3, publishedAt: null },
  hasDraft: false,
  warnings: 0,
  canEdit: true,
  ...over,
})
const team = (over: Partial<BrandsPayload> = {}): BrandsPayload => ({
  canCreate: true,
  canRenameClients: true,
  canDeleteClients: true,
  clients: [],
  brands: [],
  activity: [],
  ...over,
})

beforeEach(() => {
  vi.stubGlobal('definePageMeta', vi.fn())
  query.client = undefined
  replace.mockReset()
  vi.stubGlobal('useRoute', () => ({ params: { slug: 'acme' }, query }))
  vi.stubGlobal('useRouter', () => ({ replace }))
  vi.stubGlobal('useOrgContext', () => ({ activeOrg: ref({ id: 'org-1' }) }))
  vi.stubGlobal('useToast', () => ({ success: vi.fn() }))
  vi.stubGlobal('useRequestHeaders', () => ({}))
  vi.stubGlobal('useI18n', () => ({
    t: (k: string, p?: { version?: number; n?: number }) => (p ? `${k}(${p.version ?? p.n})` : k),
    locale: ref('en'),
  }))
  vi.stubGlobal('$fetch', async () => {
    if (answer instanceof Error) throw answer
    return answer
  })
  vi.stubGlobal(
    'useAsyncData',
    async (_k: unknown, fn: () => Promise<unknown>, opts: { default: () => unknown }) => {
      const data = ref<unknown>(opts.default())
      const error = ref<unknown>(null)
      const refresh = async () => {
        try {
          data.value = await fn()
          error.value = null
        } catch (e) {
          error.value = e
        }
      }
      await refresh()
      return { data, error, refresh }
    },
  )
})

const GTSelect = defineComponent({
  name: 'GTSelect',
  props: ['modelValue', 'options'],
  emits: ['update:modelValue'],
  template: '<i />',
})
const ClientMenu = defineComponent({
  name: 'ClientMenu',
  props: ['client', 'orgId', 'canDelete'],
  emits: ['changed'],
  template: '<i />',
})

async function open(payload: BrandsPayload | Error) {
  answer = payload
  const page = mount(
    defineComponent({ setup: () => () => h(Suspense, null, { default: () => h(Brands) }) }),
    {
      global: {
        mocks: {
          navigateTo,
          auditActionKey: (a: string) => a,
          relativeTime: () => 'then',
          absoluteDate: () => 'date',
        },
        stubs: {
          NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
          GTButton: { template: '<button><slot /></button>' },
          GTAlert: { props: ['heading'], template: '<p role="alert">{{ heading }}<slot /></p>' },
          ToneBars: true,
          GTSelect,
          ClientMenu,
        },
      },
    },
  )
  await flushPromises()
  return page
}
const card = async (over: Partial<BrandSummary>) =>
  (await open(team({ brands: [brand(over)] }))).find('.brand-card')

describe('a brand', () => {
  it('that is live and has a draft says both, and leads to the review', async () => {
    const text = (await card({ hasDraft: true })).text()
    expect(text).toContain('project.active(3)')
    expect(text).toContain('project.draftWaiting')
    expect(text).toContain('brands.review')
  })

  it('that is live only can be edited', async () => {
    const text = (await card({})).text()
    expect(text).toContain('brands.edit')
    expect(text).not.toContain('project.draftWaiting')
  })

  it('that was never published says so', async () => {
    expect((await card({ live: null, color: null })).text()).toContain('project.notPublished')
  })

  it('shows its number of contrast warnings', async () => {
    expect((await card({ warnings: 2 })).text()).toContain('brands.warnings(2)')
  })

  it('is only viewed by someone who may not edit it', async () => {
    const page = await open(team({ brands: [brand({ canEdit: false, hasDraft: true })] }))
    expect(page.find('.brand-card').text()).toContain('brands.view')
    expect(page.text()).not.toContain('brands.waiting')
  })
})

describe('the list', () => {
  it('says that loading failed, never that there are no brands, and can try again', async () => {
    const page = await open(new Error('down'))
    expect(page.find('[role=alert]').text()).toContain('brands.loadFailed')
    expect(page.text()).not.toContain('brands.first')

    answer = team({ brands: [brand({})] })
    await page.find('[role=alert] button').trigger('click')
    await flushPromises()
    expect(page.find('.brand-card').exists()).toBe(true)
  })

  it('without brands offers to create one, or tells a viewer who can', async () => {
    const first = await open(team())
    expect(first.text()).toContain('brands.firstCta')
    await first.find('button').trigger('click')
    expect(navigateTo).toHaveBeenCalledWith('/orgs/acme/new-brand')
    const viewer = await open(team({ canCreate: false }))
    expect(viewer.text()).toContain('brands.firstViewer')
    expect(viewer.find('button').exists()).toBe(false)
  })

  it('lists drafts and warnings that wait, brand by brand', async () => {
    const page = await open(
      team({
        brands: [brand({ hasDraft: true, warnings: 1 }), brand({ slug: 'ok', name: 'Fine' })],
      }),
    )
    const lines = page.findAll('.brand-lines li').map((l) => l.text())
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain('brands.draft')
    expect(lines[1]).toContain('brands.warnings(1)')
  })

  it('links a change to its brand, and only names one that is gone', async () => {
    const change = { action: 'x', actorEmail: 'a@example.com', createdAt: '2026-07-01' }
    const page = await open(
      team({
        brands: [brand({ canEdit: false })],
        activity: [
          { ...change, id: '1', targetLabel: 'Here', brandSlug: 'shop' },
          { ...change, id: '2', targetLabel: 'Gone', brandSlug: null },
        ],
      }),
    )
    const lines = page.findAll('.brand-lines li')
    expect(lines[0]!.find('a').attributes('href')).toBe('/orgs/acme/projects/shop/theme')
    expect(lines[1]!.find('a').exists()).toBe(false)
    expect(lines[1]!.text()).toContain('a@example.com')
  })
})

describe('clients', () => {
  const north = { id: 'c1', name: 'Perron Nord' }
  const harbour = { id: 'c2', name: 'Havnekompagniet' }
  const brands = [
    brand({ slug: 'a', name: 'Volbeat', clientId: 'c1' }),
    brand({ slug: 'b', name: 'Gasolin', clientId: 'c2' }),
    brand({ slug: 'c', name: 'Ally' }),
  ]
  const shown = (page: Awaited<ReturnType<typeof open>>) =>
    page
      .findAll('.client-group')
      .map((g) => [g.find('h2').text(), ...g.findAll('h3').map((x) => x.text())])

  it('are not mentioned to a team that has none', async () => {
    const page = await open(team({ brands: [brand({})] }))
    expect(page.find('.client-group__head').exists()).toBe(false)
    expect(page.findComponent(GTSelect).exists()).toBe(false)
    expect(page.find('.brand-card h2').text()).toBe('Sort Sol Shop')
    expect((await open(team({ brands: [] }))).find('.client-group').exists()).toBe(false)
  })

  it('have their brands under them, and brands without one come last', async () => {
    const page = await open(team({ clients: [harbour, north], brands }))
    expect(shown(page)).toEqual([
      ['Havnekompagniet', 'Gasolin'],
      ['Perron Nord', 'Volbeat'],
      ['clients.none', 'Ally'],
    ])
    expect(page.findAllComponents(ClientMenu)).toHaveLength(2)
  })

  it('can be chosen one at a time, which is kept in the address', async () => {
    const page = await open(team({ clients: [harbour, north], brands }))
    const filter = page.findComponent(GTSelect)
    expect(filter.props('options').map((o: { value: string }) => o.value)).toEqual([
      'all',
      'c2',
      'c1',
      'none',
    ])
    filter.vm.$emit('update:modelValue', 'c1')
    expect(replace).toHaveBeenLastCalledWith({ query: { client: 'c1' } })
    query.client = 'c1'
    await flushPromises()
    expect(shown(page)).toEqual([['Perron Nord', 'Volbeat']])
    await page.find('header button').trigger('click')
    expect(navigateTo).toHaveBeenLastCalledWith('/orgs/acme/new-brand?client=c1')
    filter.vm.$emit('update:modelValue', 'all')
    expect(replace).toHaveBeenLastCalledWith({ query: { client: undefined } })
    query.client = 'none'
    await flushPromises()
    expect(shown(page)).toEqual([['clients.none', 'Ally']])
    await page.find('header button').trigger('click')
    expect(navigateTo).toHaveBeenLastCalledWith('/orgs/acme/new-brand')
  })

  it('shows all when the address names one that is gone', async () => {
    query.client = 'deleted'
    expect(shown(await open(team({ clients: [harbour, north], brands })))).toHaveLength(3)
  })

  it('have no filter when there is only one', async () => {
    const page = await open(team({ clients: [north], brands: [brands[0]!, brands[2]!] }))
    expect(shown(page)).toHaveLength(2)
    expect(page.findComponent(GTSelect).exists()).toBe(false)
  })

  it('without brands are shown only to people who can do something about it', async () => {
    const some = { clients: [harbour, north], brands: [brands[0]!] }
    const owner = await open(team(some))
    expect(owner.text()).toContain('clients.empty')
    expect(owner.findAllComponents(ClientMenu).map((m) => m.props('canDelete'))).toEqual([
      true,
      false,
    ])
    const editor = await open(team({ ...some, canRenameClients: false, canDeleteClients: false }))
    expect(shown(editor)).toEqual([['Perron Nord', 'Volbeat']])
    expect(editor.findComponent(ClientMenu).exists()).toBe(false)
  })

  it('are read again after a change', async () => {
    const page = await open(team({ clients: [north], brands: [brands[0]!] }))
    answer = team({ clients: [{ ...north, name: 'Perron Syd' }], brands: [brands[0]!] })
    page.findComponent(ClientMenu).vm.$emit('changed')
    await flushPromises()
    expect(shown(page)[0]![0]).toBe('Perron Syd')
  })

  it('can still be renamed and deleted when the last brand is gone', async () => {
    const page = await open(team({ clients: [north], brands: [] }))
    expect(page.find('.brand-first').exists()).toBe(true)
    expect(page.findComponent(ClientMenu).props('canDelete')).toBe(true)
    const editor = await open(team({ clients: [north], brands: [], canRenameClients: false }))
    expect(editor.find('.client-group').exists()).toBe(false)
  })
})
