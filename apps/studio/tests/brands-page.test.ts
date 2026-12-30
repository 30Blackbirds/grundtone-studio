// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Suspense, defineComponent, h, ref } from 'vue'
import type { BrandSummary, BrandsPayload } from '~~/server/lib/brands'
import Brands from '../pages/orgs/[slug]/index.vue'

// Every state a brand and the list can be in, as the person sees it. Texts are
// i18n keys here. The colours and the layout are not visible to this test.

let answer: BrandsPayload | Error
const navigateTo = vi.fn()
const brand = (over: Partial<BrandSummary>): BrandSummary => ({
  id: over.slug ?? 'b',
  slug: 'shop',
  name: 'Sort Sol Shop',
  color: '#3b5bdb',
  live: { version: 3, publishedAt: null },
  hasDraft: false,
  warnings: 0,
  canEdit: true,
  ...over,
})
const team = (over: Partial<BrandsPayload> = {}): BrandsPayload => ({
  canCreate: true,
  brands: [],
  activity: [],
  ...over,
})

beforeEach(() => {
  vi.stubGlobal('definePageMeta', vi.fn())
  vi.stubGlobal('useRoute', () => ({ params: { slug: 'acme' }, query: {} }))
  vi.stubGlobal('useRouter', () => ({ replace: vi.fn() }))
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
