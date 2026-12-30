// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Suspense, defineComponent, h, ref } from 'vue'
import BrandLimit from '~~/components/BrandLimit.vue'
import NewBrand from '../pages/orgs/[slug]/new-brand.vue'
import { uiStubs } from './helpers/ui-stubs'

// What is sent, and where each answer leaves the person. The colours have their
// own test (components/BrandColors.test.ts); here they are a stand-in.

const { GTInput } = uiStubs
const post = vi.fn()
const navigateTo = vi.fn()
const success = vi.fn()
let brands: object | null

const BrandColors = defineComponent({
  name: 'BrandColors',
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template: '<i />',
})

beforeEach(() => {
  brands = { canCreate: true, brands: [], activity: [] }
  for (const f of [post, navigateTo, success]) f.mockReset()
  post.mockResolvedValue({ slug: 'sort-sol-shop' })
  vi.stubGlobal('definePageMeta', vi.fn())
  vi.stubGlobal('useHead', vi.fn())
  vi.stubGlobal('useRoute', () => ({ params: { slug: 'acme' } }))
  vi.stubGlobal('useToast', () => ({ success }))
  vi.stubGlobal('useAppConfig', () => ({ studio: {} }))
  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('$fetch', post)
  vi.stubGlobal('useI18n', () => ({
    t: (k: string, p?: { count?: number }) => (p ? `${k}(${p.count})` : k),
  }))
  vi.stubGlobal('useAsyncData', async () => ({
    data: ref(brands),
    error: ref(brands ? null : new Error('down')),
    refresh: vi.fn(),
  }))
})

async function open() {
  const page = mount(
    defineComponent({ setup: () => () => h(Suspense, null, { default: () => h(NewBrand) }) }),
    {
      global: {
        components: { ...uiStubs, BrandColors, BrandLimit },
        stubs: { ToneBars: true, ThemeSample: true, PageBackLink: true },
      },
    },
  )
  await flushPromises()
  return page
}
type Page = Awaited<ReturnType<typeof open>>
async function create(page: Page, name = 'Sort Sol Shop') {
  page.findComponent(GTInput).vm.$emit('update:modelValue', name)
  await flushPromises()
  await page.find('form').trigger('submit')
  await flushPromises()
}
const refuse = (code: string, limit?: number) =>
  post.mockRejectedValue({ data: { data: { code, limit } } })
const nameError = (page: Page) => page.findComponent(GTInput).props('errorText')

describe('a new brand', () => {
  it('is sent as a name and its brand colours, and opens on its theme', async () => {
    const page = await open()
    const colors = page.findComponent(BrandColors)
    const theme = colors.props('modelValue')
    colors.vm.$emit('update:modelValue', {
      ...theme,
      source: { ...theme.source, seeds: { primary: '#aa0033', neutral: '#777777' } },
    })
    await create(page)
    expect(post).toHaveBeenCalledWith('/api/projects', {
      method: 'POST',
      body: {
        name: 'Sort Sol Shop',
        seeds: { primary: '#aa0033', neutral: '#777777' },
        organizationSlug: 'acme',
      },
    })
    expect(success).toHaveBeenCalledWith('newBrand.saved')
    expect(navigateTo).toHaveBeenCalledWith('/orgs/acme/projects/sort-sol-shop/theme')
  })

  it('needs a name', async () => {
    const page = await open()
    await create(page, '  ')
    expect(nameError(page)).toBe('newBrand.nameMissing')
    expect(post).not.toHaveBeenCalled()
  })

  it('a taken name is said at the name, until it is changed', async () => {
    refuse('name_taken')
    const page = await open()
    await create(page)
    expect(nameError(page)).toBe('errors.name_taken')
    expect(navigateTo).not.toHaveBeenCalled()
    page.findComponent(GTInput).vm.$emit('update:modelValue', 'Another')
    await flushPromises()
    expect(nameError(page)).toBe('')
  })

  it('the limit is said with its number, and is not an error', async () => {
    refuse('quota_exceeded', 3)
    const page = await open()
    await create(page)
    expect(page.text()).toContain('limit.brands(3)')
    expect(page.text()).toContain('limit.ask')
    expect(page.text()).not.toContain('newBrand.failed')
  })

  it('any other failure is said too', async () => {
    post.mockRejectedValue(new Error('down'))
    const page = await open()
    await create(page)
    expect(page.text()).toContain('newBrand.failed')
  })
})

describe('someone who may not create brands', () => {
  it('is told so, and gets no form', async () => {
    brands = { canCreate: false, brands: [], activity: [] }
    const page = await open()
    expect(page.text()).toContain('newBrand.notAllowed')
    expect(page.find('form').exists()).toBe(false)
  })

  it('is not told so when the server did not answer', async () => {
    brands = null
    const page = await open()
    expect(page.text()).toContain('brands.loadFailed')
    expect(page.text()).not.toContain('newBrand.notAllowed')
  })
})
