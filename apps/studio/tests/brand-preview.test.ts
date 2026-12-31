// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import type { Tokens } from '~~/server/lib/tokens'

// What the preview says and loads. How it LOOKS cannot be seen here: happy-dom
// does no layout, so size, stickiness and colours are checked in a browser.

for (const name of [
  'computed',
  'ref',
  'watch',
  'useTemplateRef',
  'onMounted',
  'onBeforeUnmount',
] as const) {
  vi.stubGlobal(name, vue[name])
}
vi.stubGlobal('useI18n', () => ({
  t: (key: string, values?: object) => (values ? `${key} ${JSON.stringify(values)}` : key),
}))

const loadCurated = vi.fn()
vi.mock('~~/utils/curated-font-css', () => ({
  loadCuratedFont: (...args: unknown[]) => loadCurated(...args),
}))

let missing = false
const asked: string[] = []
class Face {
  constructor(
    public family: string,
    public src: string,
  ) {
    asked.push(src)
  }

  load() {
    return missing ? Promise.reject(new Error('404')) : Promise.resolve(this)
  }
}
vi.stubGlobal('FontFace', Face)
const inPage = new Set<Face>()
Object.defineProperty(document, 'fonts', { value: inPage, configurable: true })

const BrandPreview = (await import('~~/components/BrandPreview.vue')).default

const rock = {
  source: 'custom',
  family: 'Rock',
  weights: [700],
  files: { 700: 'fonts/heading-rock-700.woff2' },
  fallbacks: ['humanist'],
}
const withFont = { typography: { slots: { heading: rock } } } as unknown as Tokens

async function show(tokens: Tokens, props = {}) {
  const preview = mount(BrandPreview, {
    props: { tokens, mode: 'base', name: 'Sort Sol Shop', projectId: 'p1', ...props },
    global: {
      stubs: {
        GTAlert: { props: ['heading'], template: '<p class="alert">{{ heading }}</p>' },
        GTButton: { template: '<button><slot /></button>' },
        GTInput: true,
        GTBadge: true,
      },
    },
  })
  await flushPromises()
  const alerts = () => preview.findAll('.brand-preview > .alert').map((a) => a.text())
  const style = () => preview.find('.brand-preview__app').attributes('style') ?? ''
  return { preview, alerts, style }
}

beforeEach(() => {
  missing = false
  asked.length = 0
  inPage.clear()
  loadCurated.mockReset().mockResolvedValue(undefined)
})

describe('the preview of a brand', () => {
  it('puts the theme on its own part of the page and nowhere else', async () => {
    const { style } = await show({ colors: { primary: '#123456' } } as Tokens)
    expect(style()).toContain('--color-primary: #123456')
    expect(document.documentElement.getAttribute('style')).toBeNull()
  })

  it('follows a change that is not saved', async () => {
    const { preview, style } = await show({ colors: { primary: '#123456' } } as Tokens)
    await preview.setProps({ tokens: { colors: { primary: '#654321' } } as Tokens })
    await vi.waitFor(() => expect(style()).toContain('--color-primary: #654321'))
  })

  it('cannot be used, and says which mode it shows', async () => {
    const { preview } = await show({}, { mode: 'dark' })
    expect(preview.find('.brand-preview__window').attributes()).toHaveProperty('inert')
    expect(preview.find('figcaption').text()).toBe('preview.captionDark')
  })

  it('shows the pictures of the mode and the view, and a letter when a file is gone', async () => {
    const svg = (file: string) => ({ file, type: 'svg' })
    const assets = {
      logo: svg('l.svg'),
      logoDark: svg('d.svg'),
      favicon: svg('f.svg'),
      appIcon: svg('a.svg'),
    }
    const { preview } = await show({ assets } as Tokens)
    const files = () =>
      preview
        .findAll('img')
        .map((i) => i.attributes('src')!.replace('/api/projects/p1/assets/', ''))
    expect(files()).toEqual(['f.svg', 'l.svg'])
    await preview.setProps({ mode: 'dark' })
    expect(files()).toEqual(['f.svg', 'd.svg'])
    await preview.findAll('button')[2]!.trigger('click')
    expect(files()).toEqual(['a.svg', 'd.svg'])
    await preview.find('img').trigger('error')
    expect(files()).toEqual(['d.svg'])
    expect(preview.find('b.brand-preview__icon').text()).toBe('S')
  })

  it('says so when an uploaded font cannot be loaded', async () => {
    missing = true
    const { alerts } = await show(withFont)
    expect(alerts()).toEqual(['preview.fontMissing {"name":"Rock"}'])
    expect(inPage.size).toBe(0)
  })

  it('loads the new file after an upload', async () => {
    missing = true
    const { preview, alerts, style } = await show(withFont)
    missing = false
    const heading = { ...rock, files: { 700: 'fonts/heading-rock-700-b.woff2' } }
    await preview.setProps({ tokens: { typography: { slots: { heading } } } as unknown as Tokens })
    await flushPromises()
    expect(alerts()).toEqual([])
    expect(asked).toEqual([
      'url("/api/projects/p1/assets/fonts/heading-rock-700.woff2")',
      'url("/api/projects/p1/assets/fonts/heading-rock-700-b.woff2")',
    ])
    expect(style()).toContain('brand-preview-heading')
  })

  it('shows code in the font for code', async () => {
    const mono = { ...rock, files: { 700: 'fonts/mono-rock-700.woff2' } }
    const { preview, style } = await show({ typography: { slots: { mono } } } as unknown as Tokens)
    expect(style()).toContain("--font-family-mono: 'brand-preview-mono'")
    expect([...inPage].map((f) => f.family)).toEqual(['brand-preview-mono'])
    expect(preview.find('code').exists()).toBe(true)
  })

  it('takes its fonts with it when it is closed', async () => {
    const { preview } = await show(withFont)
    expect(inPage.size).toBe(1)
    preview.unmount()
    expect(inPage.size).toBe(0)
  })
})
