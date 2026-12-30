// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import TokenColorField from './TokenColorField.vue'

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))

const GTInput = {
  name: 'GTInput',
  props: ['modelValue', 'label', 'errorText'],
  emits: ['update:modelValue', 'blur'],
  template: '<i />',
}
function field(modelValue: string | undefined, props = {}) {
  const w = mount(TokenColorField, {
    props: { label: 'Page background', modelValue, ...props },
    global: { components: { GTInput } },
  })
  const code = () => w.findComponent(GTInput)
  return {
    w,
    write: async (v: string) => {
      code().vm.$emit('update:modelValue', v)
      await nextTick()
    },
    blur: async () => {
      code().vm.$emit('blur')
      await nextTick()
    },
    text: () => code().props('modelValue'),
    error: () => code().props('errorText'),
    picker: () => w.find('input[type=color]').element as HTMLInputElement,
    sent: () => (w.emitted('update:modelValue') ?? []).map(([v]) => v),
  }
}

describe('a colour field', () => {
  it.each(['#abc', '#aabbcc', '#aabbcc80', 'rgb(1 2 3 / 50%)', 'red'])('takes %s', async (v) => {
    const f = field('#0059b3')
    await f.write(v)
    expect(f.sent()).toEqual([v])
    expect(f.error()).toBeUndefined()
  })

  it('keeps text that is not a colour out of the draft, and says so', async () => {
    const f = field('#0059b3')
    await f.write('#12345')
    expect(f.sent()).toEqual([])
    expect(f.text()).toBe('#12345')
    expect(f.error()).toBe('validation.cssColor')
  })

  it('asks the browser about words: "re" is on its way to "red"', async () => {
    vi.stubGlobal('CSS', { supports: (_: string, v: string) => v === 'red' })
    const f = field('#0059b3')
    await f.write('re')
    expect(f.sent()).toEqual([])
    await f.write('red')
    expect(f.sent()).toEqual(['red'])
    vi.stubGlobal('CSS', undefined)
  })

  it('puts the colour back when it is left empty', async () => {
    const f = field('#0059b3')
    await f.write('')
    expect(f.error()).toBeUndefined()
    await f.blur()
    expect(f.text()).toBe('#0059b3')
    expect(f.sent()).toEqual([])
  })

  it('has a picker and a code that follow each other', async () => {
    const f = field('#abc')
    expect(f.picker().value).toBe('#aabbcc')
    await f.w.find('input[type=color]').setValue('#112233')
    expect(f.sent()).toEqual(['#112233'])
    await f.w.setProps({ modelValue: '#445566' })
    expect(f.text()).toBe('#445566')
    expect(f.picker().value).toBe('#445566')
  })

  it.each([
    ['rgba(255,255,255,0.7)', '#ffffff'],
    ['rgb(1 2 3 / 50%)', '#010203'],
    ['#aabbcc80', '#aabbcc'],
  ])('starts the picker at %s without its transparency', (value, start) => {
    expect(field(value).picker().value).toBe(start)
  })
})

describe('a brand colour', () => {
  it.each(['#00', 'red', 'rgb(1 2 3)', '#0059b3ff'])('is hex only: %s', async (v) => {
    const f = field('#0059b3', { brand: true })
    await f.write(v)
    expect(f.sent()).toEqual([])
    expect(f.error()).toBe('validation.hexColor')
  })

  it.each(['#abc', '#B3005A'])('takes %s', async (v) => {
    const f = field('#0059b3', { brand: true })
    await f.write(v)
    expect(f.sent()).toEqual([v])
  })
})
