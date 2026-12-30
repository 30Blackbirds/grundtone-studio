// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import {
  GTButton,
  GTCheckbox,
  GTCheckboxGroup,
  GTDetails,
  GTFileUpload,
  GTInput,
  GTRadioGroup,
  GTSelect,
} from '@grundtone/vue'
import { ref } from 'vue'
import type { FontSlot } from '~~/server/lib/tokens'
import AssetUpload from './AssetUpload.vue'
import FontLicence from './FontLicence.vue'
import FontSlotEditor from './FontSlotEditor.vue'

// The real Grundtone fields, because what is measured is what a person can press.
// Not measured: how it looks, and that a file reaches the storage.

const send = vi.fn()
vi.stubGlobal('$fetch', (...args: unknown[]) => send(...args))
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('en') }))

const OWN = {
  source: 'custom',
  family: 'Bad Reputation',
  weights: [400],
  files: { '400': 'heading-400.woff2' },
  fallbacks: ['system-grotesk'],
} satisfies FontSlot

function open(modelValue: FontSlot | null, remainingBudget = 3) {
  return mount(FontSlotEditor, {
    props: { modelValue, slotKey: 'heading', projectId: 'p1', remainingBudget },
    global: {
      components: {
        FontLicence,
        AssetUpload,
        GTButton,
        GTCheckbox,
        GTCheckboxGroup,
        GTDetails,
        GTFileUpload,
        GTInput,
        GTRadioGroup,
        GTSelect,
      },
      stubs: { NuxtLink: { template: '<a><slot /></a>' } },
    },
  })
}
type Editor = ReturnType<typeof open>

const licence = (w: Editor) => w.getComponent(GTCheckbox).get('input')

async function choose(w: Editor, size = 10) {
  w.getComponent(GTFileUpload).vm.$emit('change', [
    new File([new Uint8Array(size)], 'joan.woff2', { type: 'font/woff2' }),
  ])
  await flushPromises()
}

const slots = (w: Editor) => (w.emitted('update:modelValue') ?? []).map(([slot]) => slot)

describe('FontSlotEditor', () => {
  beforeEach(() => send.mockReset())

  it('takes no file before the licence is confirmed, also when the font has files already', async () => {
    const w = open(OWN)
    expect(w.text()).toContain('heading-400.woff2')
    expect((licence(w).element as HTMLInputElement).checked).toBe(false)
    expect(w.findComponent(GTFileUpload).exists()).toBe(false)

    await licence(w).setValue(true)
    expect(w.findComponent(GTFileUpload).exists()).toBe(true)
  })

  it('sends the moment of the tick with the file, and keeps the files that were there', async () => {
    send.mockResolvedValue({ file: 'heading-700.woff2', weight: 700 })
    const w = open(OWN)
    await licence(w).setValue(true)
    await choose(w)

    const [url, options] = send.mock.calls[0]!
    expect(url).toBe('/api/projects/p1/assets/font')
    expect(options.query.licenceAcceptedAt).toMatch(/^\d{4}-\d\d-\d\dT/)
    expect(slots(w).at(-1)).toMatchObject({
      files: { '400': 'heading-400.woff2', '700': 'heading-700.woff2' },
    })
  })

  it('says that the file is wrong only when the server said so', async () => {
    const w = open(OWN)
    await licence(w).setValue(true)

    send.mockRejectedValueOnce({ data: { data: { code: 'unsupported_format' } } })
    await choose(w)
    expect(w.text()).toContain('brandAssets.errFontFormat')

    send.mockRejectedValueOnce({ statusCode: 500 })
    await choose(w)
    expect(w.text()).toContain('brandAssets.errNotStored')
    expect(w.text()).not.toContain('brandAssets.errFontFormat')
  })

  it('always keeps one thickness, and adds none when the brand has all its files', async () => {
    const font = {
      source: 'curated',
      family: 'Inter',
      weights: [400],
      fallbacks: ['system-grotesk'],
    } satisfies FontSlot
    const boxes = (w: Editor) =>
      w
        .getComponent(GTCheckboxGroup)
        .findAll('input')
        .map((i) => (i.element as HTMLInputElement).disabled)

    expect(boxes(open(font))).toEqual([true, false, false, false, false])
    expect(boxes(open(font, 0))).toEqual([true, true, true, true, true])

    const w = open(font)
    await w.getComponent(GTCheckboxGroup).findAll('input')[3]!.setValue(true)
    expect(slots(w).at(-1)).toMatchObject({ weights: [400, 700] })
  })
})
