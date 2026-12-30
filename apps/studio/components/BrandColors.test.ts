// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { finishTheme, type StoredTheme, type ThemeSource } from '~~/utils/theme-source'
import BrandColors from './BrandColors.vue'

vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
}))

const TokenColorField = {
  name: 'TokenColorField',
  props: ['label', 'modelValue', 'brand'],
  emits: ['update:modelValue'],
  template: '<div><input /><slot /></div>',
}

function brandColors(seeds: ThemeSource['seeds'], overrides = { light: {}, dark: {} }, props = {}) {
  const w = mount(BrandColors, {
    attachTo: document.body,
    props: {
      modelValue: finishTheme({ seeds, overrides }),
      'onUpdate:modelValue': (modelValue: StoredTheme) => w.setProps({ modelValue }),
      ...props,
    },
    global: {
      components: { TokenColorField, GTButton: { template: '<button><slot /></button>' } },
    },
  })
  const fields = () => w.findAllComponents(TokenColorField)
  return {
    w,
    fields,
    labels: () => fields().map((f) => f.props('label')),
    theme: () => w.props('modelValue') as StoredTheme,
    press: (label: string) =>
      w
        .findAll('button')
        .find((b) => b.text() === label)!
        .trigger('click'),
    status: () => w.find('[role=status]').text(),
  }
}

describe('the brand colours', () => {
  it('adds and removes the two that are optional, and the focus follows', async () => {
    const { w, labels, theme, press } = brandColors({ primary: '#0059b3' })
    expect(labels()).toEqual(['brandColors.primary'])
    await press('brandColors.addNeutral')
    await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'))
    expect(labels()).toEqual(['brandColors.primary', 'brandColors.neutral'])
    expect(theme().source?.seeds.neutral).toMatch(/^#/)
    await press('brandColors.remove')
    expect(theme()).toEqual(
      finishTheme({ seeds: { primary: '#0059b3' }, overrides: { light: {}, dark: {} } }),
    )
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(w.find('[data-add=neutral]').element),
    )
  })

  it('changes every generated colour and no colour set by hand', async () => {
    const { fields, theme } = brandColors(
      { primary: '#0059b3' },
      { light: { text: '#333333' }, dark: {} },
    )
    fields()[0]!.vm.$emit('update:modelValue', '#b3005a')
    await nextTick()
    expect(theme().source).toEqual({
      seeds: { primary: '#b3005a' },
      overrides: { light: { text: '#333333' }, dark: {} },
    })
    expect(theme().tokens.colors).toMatchObject({ primary: '#b3005a', text: '#333333' })
  })
})

describe('a main colour that text cannot be read on', () => {
  it('is kept, and the page says which colour is used instead', () => {
    const { status, fields } = brandColors({ primary: '#ffee00' })
    expect(fields()[0]!.props('modelValue')).toBe('#ffee00')
    expect(status()).toMatch(/brandColors\.moved \{"color":"#[0-9a-f]{6}","seed":"#ffee00"\}/)
  })

  it('is not mentioned when the colour is fine, or when buttons are set by hand', () => {
    expect(brandColors({ primary: '#0059B3' }).status()).not.toContain('brandColors.moved ')
    const own = { light: { primary: '#000000' }, dark: { primary: '#ffffff' } }
    expect(brandColors({ primary: '#ffee00' }, own).status()).toBe('')
  })
})

it('shows someone who may only look the colours without fields', () => {
  const { w, fields } = brandColors({ primary: '#0059b3' }, undefined, { canEdit: false })
  expect(fields()).toHaveLength(0)
  expect(w.findAll('button')).toHaveLength(0)
  expect(w.text()).toContain('#0059b3')
})
