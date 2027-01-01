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
import type { FontSlotKey } from '@grundtone-studio/brand-fonts'
import AssetUpload from './AssetUpload.vue'
import FontLicence from './FontLicence.vue'
import FontSlotEditor from './FontSlotEditor.vue'

// The real Grundtone fields, because what is measured is what a person can press.
// Not measured: how it looks, and that a file reaches the storage.

// Packing has its own test, with a real font. Here a file is what its name says.
const packed = new Blob(['packed'], { type: 'font/woff2' })
vi.mock('~~/lib/font-to-woff2', async (original) => {
  const { FontFileError } = await original<typeof import('~~/lib/font-to-woff2')>()
  return {
    FontFileError,
    toWoff2: async (file: File) => {
      if (file.name.startsWith('broken')) throw new FontFileError('unsupported_format')
      if (file.name.startsWith('huge')) throw new FontFileError('too_large')
      return file.name.endsWith('.woff2') ? file : packed
    },
  }
})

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

function open(modelValue: FontSlot | null, remainingBudget = 3, slotKey: FontSlotKey = 'heading') {
  return mount(FontSlotEditor, {
    props: { modelValue, slotKey, projectId: 'p1', remainingBudget },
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

async function choose(w: Editor, names = ['joan-bold.woff2'], tooLarge: string[] = []) {
  const field = w.getComponent(GTFileUpload).vm
  for (const name of tooLarge) field.$emit('error', name)
  if (names.length > 0) {
    field.$emit(
      'change',
      names.map((name) => new File(['x'], name, { type: 'font/woff2' })),
    )
  }
  await flushPromises()
}

/** The server: it keeps the file and says what it is called. */
const store = (_url: string, { query }: { query: { slot: string; weight: number } }) =>
  Promise.resolve({ file: `${query.slot}-${query.weight}.woff2`, weight: query.weight })
const message = (w: Editor) => w.getComponent(GTFileUpload).props('errorText')

const slots = (w: Editor) => (w.emitted('update:modelValue') ?? []).map(([slot]) => slot)

describe('FontSlotEditor', () => {
  // In braces: a function that is returned here is called after the test.
  beforeEach(() => {
    send.mockReset()
  })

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

  it('sends a TTF or OTF packed for the web, and still shows the name the person knows', async () => {
    send.mockImplementation(store)
    const w = open(null)
    await w.getComponent(GTRadioGroup).findAll('input')[2]!.setValue(true)
    await w.getComponent(GTInput).get('input').setValue('Bad Reputation')
    await licence(w).setValue(true)
    await choose(w, ['joan-bold.ttf', 'joan-regular.otf'])
    expect(send.mock.calls.map(([, options]) => options.body)).toEqual([packed, packed])
    expect(w.text()).toContain('joan-bold.ttf')
    expect(slots(w).at(-1)).toMatchObject({ weights: [400, 700] })
  })

  it('names a file that could not be packed, and keeps the others', async () => {
    send.mockImplementation(store)
    const w = open(OWN)
    await licence(w).setValue(true)
    await choose(w, ['broken-bold.ttf', 'huge-medium.otf', 'joan-semibold.ttf'])
    expect(send).toHaveBeenCalledOnce()
    expect(message(w)).toContain('broken-bold.ttf: brandAssets.errFontFormat')
    expect(message(w)).toContain('huge-medium.otf: brandAssets.errFontTooLarge')
    expect(slots(w).at(-1)).toMatchObject({ weights: [400, 600] })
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

  it('takes several files at once and reads the thickness of each in its name', async () => {
    send.mockImplementation(store)
    const w = open({ ...OWN, files: {}, weights: [] } as unknown as FontSlot)
    await licence(w).setValue(true)
    await choose(w, ['Joan-Regular.woff2', 'Joan-Bold.woff2'])
    expect(send).toHaveBeenCalledTimes(2)
    expect(slots(w)).toHaveLength(1)
    expect(slots(w)[0]).toMatchObject({
      weights: [400, 700],
      files: { '400': 'heading-400.woff2', '700': 'heading-700.woff2' },
    })
  })

  it('keeps the files that worked and names each that did not', async () => {
    send.mockImplementation((url, options) =>
      options.query.weight === 500
        ? Promise.reject({ data: { data: { code: 'unsupported_format' } } })
        : store(url, options),
    )
    const w = open(OWN)
    await licence(w).setValue(true)
    await choose(w, ['a-medium.woff2', 'a-bold.woff2', 'a-700.woff2'], ['huge.woff2'])
    expect(send).toHaveBeenCalledTimes(2)
    expect(slots(w).at(-1)).toMatchObject({ weights: [400, 700] })
    expect(message(w)).toBe(
      [
        'huge.woff2: brandAssets.errFontTooLarge',
        'a-700.woff2: brandAssets.errSameWeight',
        'a-medium.woff2: brandAssets.errFontFormat',
      ].join(' '),
    )
  })

  it('takes the regular file for 400, not the italic or light one before it', async () => {
    send.mockImplementation(store)
    const w = open(null)
    w.getComponent(GTRadioGroup).vm.$emit('update:modelValue', 'custom')
    await flushPromises()
    await w.getComponent(GTInput).setValue('Joan')
    await licence(w).setValue(true)
    await choose(w, [
      'Joan-Italic.woff2',
      'Joan-Light.woff2',
      'Joan-Regular.woff',
      'Joan-Regular.woff2',
    ])
    expect(send.mock.calls.map(([, o]) => [o.body.name, o.query.weight])).toEqual([
      ['Joan-Regular.woff2', 400],
    ])
    expect(message(w)).toBe(
      [
        'Joan-Italic.woff2: brandAssets.errItalic',
        'Joan-Regular.woff: brandAssets.errFontFormat',
        'Joan-Light.woff2: brandAssets.errSameWeight',
      ].join(' '),
    )
    // The list says the name the person knows.
    expect(w.get('.brand-lines code').text()).toBe('Joan-Regular.woff2')
  })

  it('does not put a light file in the place of the regular one', async () => {
    const w = open(OWN)
    await licence(w).setValue(true)
    await choose(w, ['Joan-Light.woff2'])
    expect(send).not.toHaveBeenCalled()
    expect(message(w)).toBe('Joan-Light.woff2: brandAssets.errSameWeight')
  })

  it('brings back no more than there is room for', async () => {
    const inter = {
      source: 'curated',
      family: 'Inter',
      weights: [400, 500, 600, 700, 800],
      fallbacks: ['humanist'],
    } satisfies FontSlot
    const w = open(inter, 0)
    const kind = w.getComponent(GTRadioGroup).vm
    kind.$emit('update:modelValue', 'none')
    await w.setProps({ modelValue: null, remainingBudget: 2 })
    kind.$emit('update:modelValue', 'curated')
    expect(slots(w).at(-1)).toMatchObject({ weights: [400, 500] })
  })

  it('leaves out a file when another text took the last place meanwhile', async () => {
    let answer = (_: unknown) => {}
    send.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const w = open(OWN, 1)
    await licence(w).setValue(true)
    await choose(w)
    await w.setProps({ remainingBudget: 0 })
    answer({ file: 'heading-700.woff2', weight: 700 })
    await flushPromises()
    expect(slots(w)).toEqual([])
    expect(w.get('[role=alert]').text()).toBe('joan-bold.woff2: brandAssets.budgetFull')
  })

  it('still says what went wrong when the brand has all its files afterwards', async () => {
    send.mockImplementation(store)
    const w = open(OWN, 1)
    await licence(w).setValue(true)
    await choose(w, ['a-bold.woff2'], ['huge.woff2'])
    await w.setProps({ remainingBudget: 0 })
    expect(w.get('[role=alert]').text()).toBe('huge.woff2: brandAssets.errFontTooLarge')
  })

  it('says a file is too large when it is the only one', async () => {
    const w = open(OWN)
    await licence(w).setValue(true)
    await choose(w, [], ['huge.woff2'])
    expect(message(w)).toBe('huge.woff2: brandAssets.errFontTooLarge')
    expect(send).not.toHaveBeenCalled()
    expect(slots(w)).toEqual([])
  })

  it('sends nothing when the brand has no room for all, but a new file may replace one', async () => {
    send.mockImplementation(store)
    const w = open(OWN, 1)
    await licence(w).setValue(true)
    await choose(w, ['a-medium.woff2', 'a-bold.woff2'])
    expect(send).not.toHaveBeenCalled()
    expect(message(w)).toBe('brandAssets.errTooMany')

    await choose(w, ['a-regular.woff2', 'a-bold.woff2'])
    expect(send).toHaveBeenCalledTimes(2)
  })

  const TWO = {
    ...OWN,
    weights: [400, 700],
    files: { '400': 'a.woff2', '700': 'b.woff2' },
  } satisfies FontSlot

  it('changes the thickness of a file, and lets two files change places', async () => {
    const w = open(TWO)
    document.body.append(w.element)
    const select = () => w.findAllComponents(GTSelect)[0]!
    expect(select().props('modelValue')).toBe('400')
    select().vm.$emit('update:modelValue', '700')
    await flushPromises()
    expect(slots(w).at(-1)).toMatchObject({ files: { '400': 'b.woff2', '700': 'a.woff2' } })
    // Focus is still at the same file, which is the second line now.
    expect(document.activeElement).toBe(w.findAll('.brand-lines select')[1]!.element)

    select().vm.$emit('update:modelValue', '500')
    await flushPromises()
    expect(slots(w).at(-1)).toMatchObject({
      weights: [500, 700],
      files: { '500': 'b.woff2', '700': 'a.woff2' },
    })
  })

  it('has one line for a file that is chosen again after its thickness was changed', async () => {
    const w = open({ ...OWN, weights: [500], files: { '500': 'heading-400.woff2' } })
    send.mockImplementation(store)
    await licence(w).setValue(true)
    await choose(w, ['joan.woff2'])
    expect(slots(w).at(-1)).toMatchObject({ weights: [400], files: { '400': 'heading-400.woff2' } })
  })

  it('does not bring the files back when the person chose the library meanwhile', async () => {
    let answer = (_: unknown) => {}
    send.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const w = open(OWN)
    await licence(w).setValue(true)
    await choose(w)
    w.getComponent(GTRadioGroup).vm.$emit('update:modelValue', 'curated')
    answer({ file: 'heading-700.woff2', weight: 700 })
    await flushPromises()
    expect(slots(w).at(-1)).toMatchObject({ source: 'curated' })
  })

  it('says that no font is chosen, and can go back to none', async () => {
    const w = open(null, 3, 'mono')
    const kind = () => w.getComponent(GTRadioGroup)
    expect(kind().props('modelValue')).toBe('none')
    kind().vm.$emit('update:modelValue', 'curated')
    await flushPromises()
    expect(slots(w)).toEqual([
      {
        source: 'curated',
        family: 'IBM Plex Mono',
        weights: [400],
        fallbacks: ['monospace'],
      },
    ])
    kind().vm.$emit('update:modelValue', 'none')
    expect(slots(w).at(-1)).toBeNull()
  })

  it('offers no font from the library when there is no room for one', () => {
    const library = (w: Editor) => w.getComponent(GTRadioGroup).props('options')[1]
    expect(library(open(null, 0))).toMatchObject({ value: 'curated', disabled: true })
    expect(library(open(OWN, 0))).toMatchObject({ disabled: false })
  })
})
