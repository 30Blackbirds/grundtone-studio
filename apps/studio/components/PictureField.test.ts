// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { GTButton, GTFileUpload } from '@grundtone/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { Tokens } from '~~/server/lib/tokens'
import type { Picture } from '~~/utils/brand-files'
import AssetUpload from './AssetUpload.vue'
import PictureField from './PictureField.vue'

// What is sent, what the theme becomes, and which file each picture shows. How it
// looks is checked in a browser.

const send = vi.fn()
vi.stubGlobal('$fetch', (...args: unknown[]) => send(...args))
vi.stubGlobal('useI18n', () => ({
  t: (key: string, values?: object) => (values ? `${key} ${JSON.stringify(values)}` : key),
  locale: ref('en'),
}))

const logo = { file: 'logo-a.svg', type: 'svg' } as const
const favicon = { file: 'favicon-b.png', type: 'png' } as const
const url = (file: string) => `/api/projects/p1/assets/${file}`

function open(kind: Picture, tokens: Tokens) {
  const w = mount(PictureField, {
    props: {
      kind,
      projectId: 'p1',
      brandName: 'Sort Sol Shop',
      modelValue: tokens,
      'onUpdate:modelValue': (modelValue: Tokens) => w.setProps({ modelValue }),
    },
    global: { components: { AssetUpload, GTButton, GTFileUpload } },
  })
  const choose = async () => {
    w.getComponent(GTFileUpload).vm.$emit('change', [new File(['x'], 'x.png')])
    await flushPromises()
  }
  const shown = () => [...new Set(w.findAll('img').map((i) => i.attributes('src')))]
  return { w, choose, shown, tokens: () => w.props('modelValue') as Tokens }
}

describe('PictureField', () => {
  beforeEach(() => send.mockReset())

  it.each([
    ['logo', 'logo'],
    ['logoDark', 'logo'],
    ['favicon', 'icon'],
    ['appIcon', 'icon'],
  ] as const)('sends the %s to its own place and keeps the others', async (kind, route) => {
    const stored = { file: 'new.png', type: 'png' }
    send.mockResolvedValue(stored)
    const other = kind === 'logo' ? { favicon } : { logo }
    const { choose, tokens, shown } = open(kind, { assets: other, radius: { sm: '1px' } })
    await choose()
    expect(send.mock.calls[0]).toMatchObject([
      `/api/projects/p1/assets/${route}`,
      { method: 'POST', query: { kind } },
    ])
    expect(tokens()).toEqual({ assets: { ...other, [kind]: stored }, radius: { sm: '1px' } })
    expect(shown()).toEqual([url('new.png')])
  })

  it('shows the picture that is used when the brand has none of its own', () => {
    expect(open('logoDark', { assets: { logo } }).shown()).toEqual([url(logo.file)])
    expect(open('favicon', { assets: { logo } }).shown()).toEqual([url(logo.file)])
    expect(open('appIcon', { assets: { logo } }).shown()).toEqual([url(logo.file)])
    expect(open('appIcon', { assets: { logo, favicon } }).shown()).toEqual([url(favicon.file)])
    expect(open('logo', { assets: { favicon } }).shown()).toEqual([])
  })

  it('shows each logo on the page it is for', () => {
    const theme: Tokens = {
      colors: { background: '#fefefe' },
      dark: { colors: { background: '#010203' } },
      assets: { logo },
    }
    const page = (kind: Picture) => open(kind, theme).w.get('.picture').attributes('style')
    expect(page('logo')).toMatch(/#fefefe|254, 254, 254/)
    expect(page('logoDark')).toMatch(/#010203|1, 2, 3/)
  })

  it('removes its own picture only, and cannot remove one that is not its own', async () => {
    const { w, tokens } = open('favicon', { assets: { logo, favicon } })
    await w.getComponent(GTButton).trigger('click')
    expect(tokens()).toEqual({ assets: { logo } })
    expect(w.findComponent(GTButton).exists()).toBe(false)

    const last = open('favicon', { assets: { favicon } })
    await last.w.getComponent(GTButton).trigger('click')
    expect(last.tokens()).toEqual({})
  })

  it('says why a picture was refused, with its size, and changes nothing', async () => {
    const { w, choose, tokens } = open('favicon', { assets: { favicon } })
    const refuse = (data: object) => send.mockRejectedValueOnce({ data: { data } })
    refuse({ code: 'not_square', width: 90, height: 60 })
    await choose()
    expect(w.text()).toContain('brandAssets.errNotSquare {"width":90,"height":60}')
    refuse({ code: 'too_small', width: 32, height: 32, min: 48 })
    await choose()
    expect(w.text()).toContain('brandAssets.errTooSmall {"width":32,"height":32,"min":48}')
    refuse({ code: 'unsupported_format' })
    await choose()
    expect(w.text()).toContain('brandAssets.errPictureFormat')
    refuse({ code: 'too_large' })
    await choose()
    expect(w.text()).toContain('brandAssets.errTooLarge')
    send.mockRejectedValueOnce({ statusCode: 500 })
    await choose()
    expect(w.text()).toContain('brandAssets.errNotStored')
    expect(tokens()).toEqual({ assets: { favicon } })
  })
})
