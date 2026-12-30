// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { Tokens } from '~~/server/lib/tokens'
import { finishTheme, type StoredTheme } from '~~/utils/theme-source'
import TokenColorRow from './TokenColorRow.vue'
import TokenEditor from './TokenEditor.vue'

vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: object | number) =>
    typeof params === 'object' ? `${key} ${JSON.stringify(params)}` : key,
}))

const leaf = (name: string, props: string[], emits: string[] = []) => ({
  name,
  props,
  emits,
  template: '<i><slot /></i>',
})
const TokenColorField = {
  ...leaf('TokenColorField', ['label', 'modelValue'], ['update:modelValue']),
  template: '<i><slot name="source" /><slot /></i>',
}
const GTInput = leaf('GTInput', ['modelValue', 'label', 'errorText'], ['update:modelValue'])

function editor(given: Tokens | StoredTheme, props = {}) {
  const modelValue = 'tokens' in given ? given : { tokens: given, source: null }
  const w = mount(TokenEditor, {
    props: { modelValue, projectId: 'p1', brandName: 'Volbeat', canEdit: true, ...props },
    global: {
      components: {
        TokenColorRow,
        TokenColorField,
        GTInput,
        BrandColors: leaf('BrandColors', ['modelValue', 'canEdit']),
        MakeTheme: leaf('MakeTheme', ['theme', 'mode'], ['accept', 'cancel']),
        GTConfirmDialog: leaf('GTConfirmDialog', ['open', 'message'], ['confirm', 'update:open']),
        BrandAssetsSection: leaf('BrandAssetsSection', ['modelValue', 'part']),
        GTAlert: {
          props: ['heading'],
          template: '<div><b class="alert">{{ heading }}</b><slot /></div>',
        },
        GTButton: { template: '<button><slot /></button>' },
        GTDetails: { props: ['summary'], template: '<div>{{ summary }}<slot /></div>' },
        GTSummaryList: leaf('GTSummaryList', ['title']),
        GTSummaryItem: {
          props: ['label'],
          template: '<p class="item">{{ label }}: <slot /></p>',
        },
      },
    },
  })
  const press = (label: string) =>
    w
      .findAll('button')
      .find((b) => b.text() === label)!
      .trigger('click')
  const rows = () => w.findAllComponents(TokenColorRow)
  const row = (slot: string) => rows().find((r) => r.props('slotName') === slot)!
  const lastTheme = () => w.emitted('update:modelValue')!.at(-1)![0] as StoredTheme
  const last = () => lastTheme().tokens
  return {
    lastTheme,
    w,
    press,
    rows,
    row,
    last,
    notice: () => w.find('[role=status]').text(),
  }
}

const light = { colors: { primary: '#0059b3', background: '#ffffff', text: '#111111' } } as Tokens
const both = { ...light, dark: { colors: { background: '#111111' } } } as Tokens

describe('the colours', () => {
  it('starts with the five most used, then all of them', () => {
    const { rows, w } = editor(light)
    expect(
      rows()
        .slice(0, 5)
        .map((r) => r.props('slotName')),
    ).toEqual(['primary', 'onPrimary', 'background', 'text', 'textSecondary'])
    expect(rows()).toHaveLength(5 + 42)
    expect(w.text()).toContain('tokens.all {"count":42,"set":3}')
  })

  it('changes one colour and leaves the rest', () => {
    const { row, last } = editor({ ...light, radius: { md: '9px' } } as Tokens)
    row('text').vm.$emit('change', '#222222')
    expect(last()).toEqual({
      colors: { ...light.colors, text: '#222222' },
      radius: { md: '9px' },
    })
  })

  it('going back to the default removes the colour: the server refuses an empty one', () => {
    const { row, last } = editor(light)
    row('text').vm.$emit('reset')
    expect(last().colors).toEqual({ primary: '#0059b3', background: '#ffffff' })
  })

  it('writes dark in its own layer, and removes the layer with its last colour', () => {
    const { row, last } = editor(both, { mode: 'dark' })
    row('text').vm.$emit('change', '#eeeeee')
    expect(last()).toEqual({
      ...light,
      dark: { colors: { background: '#111111', text: '#eeeeee' } },
    })
    const other = editor(both, { mode: 'dark' })
    other.row('background').vm.$emit('reset')
    expect(other.last()).toEqual(light)
  })

  it('says where each colour comes from', () => {
    const { row } = editor(both, { mode: 'dark' })
    expect(['background', 'text', 'secondary'].map((s) => row(s).props('source'))).toEqual([
      'set',
      'light',
      'default',
    ])
    expect(row('text').props('value')).toBe('#111111')
    expect(row('secondary').props('value')).toMatch(/^#/)
  })
})

describe('contrast', () => {
  it('says in words what is wrong next to the colour, rounded down', () => {
    // 4.48 : 1, which a plain rounding would show as the 4.5 it does not reach.
    const { row } = editor({ colors: { ...light.colors, text: '#777777' } } as Tokens)
    const said = row('background').find('[data-poor=true]').text()
    expect(said).toMatch(/^contrast\.poor/)
    const onSurface = JSON.parse(/contrast\.poor (\{.*?\})/.exec(row('text').text())![1]!)
    expect(onSurface.needs).toBe(4.5)
    expect(Number(onSurface.ratio)).toBeLessThan(4.5)
  })

  it('sums up both modes, also the one not on screen', () => {
    const { notice } = editor(both)
    expect(notice()).toContain('contrast.summary')
    expect(notice()).toContain('tokens.modeDark')
  })

  it('says so when a colour cannot be calculated', () => {
    const { row } = editor({ colors: { ...light.colors, text: '#11111180' } } as Tokens)
    expect(row('text').text()).toContain('contrast.unknown')
    expect(row('text').find('[data-poor=true]').exists()).toBe(false)
  })
})

describe('the other parts', () => {
  it('changes and clears a length', async () => {
    const { w, press, last } = editor({ radius: { md: '9px', sm: '2px' } } as Tokens)
    await press('tokens.part.shape')
    const md = w.findAllComponents(GTInput).filter((i) => i.props('label') === 'tokens.size.md')[0]!
    expect(md.props('modelValue')).toBe('9px')
    md.vm.$emit('update:modelValue', '12px')
    expect(last().radius).toEqual({ md: '12px', sm: '2px' })
    md.vm.$emit('update:modelValue', '')
    expect(last().radius).toEqual({ sm: '2px' })
  })

  it('changes a font family and keeps the chosen fonts', async () => {
    const slots = { heading: { family: 'Rock' } }
    const { w, press, last } = editor({ typography: { slots } } as unknown as Tokens)
    await press('tokens.part.fonts')
    w.findAllComponents(GTInput)
      .find((i) => i.props('label') === 'tokens.font.base')!
      .vm.$emit('update:modelValue', 'Inter')
    expect(last().typography).toEqual({ slots, fontFamily: { base: 'Inter' } })
  })
})

describe('someone who may only look', () => {
  it('is told who can change it, and gets values without fields in every part', async () => {
    const { w, press } = editor(
      { ...light, typography: { slots: { heading: { family: 'Rock' } } } } as unknown as Tokens,
      { canEdit: false },
    )
    expect(w.find('.alert').text()).toBe('tokens.viewOnly')
    expect(w.text()).toContain('#0059b3')
    for (const part of ['colors', 'logo', 'fonts', 'shape']) {
      await press(`tokens.part.${part}`)
      expect(w.findAll('input')).toHaveLength(0)
      expect(w.findAllComponents(TokenColorField)).toHaveLength(0)
      expect(w.findAllComponents(GTInput)).toHaveLength(0)
      expect(w.findComponent({ name: 'BrandAssetsSection' }).exists()).toBe(false)
    }
    await press('tokens.part.fonts')
    expect(w.findAll('.item').map((i) => i.text())[0]).toBe('brandAssets.slot.heading.title: Rock')
  })
})

describe('a theme made from brand colours', () => {
  const made = finishTheme({
    seeds: { primary: '#0059b3' },
    overrides: { light: { text: '#333333' }, dark: { background: '#101418', surface: '#1a1f24' } },
  })

  it('says in words what is generated and what is set, in light and dark apart', () => {
    const light = editor(made)
    const dark = editor(made, { mode: 'dark' })
    const said = (e: typeof light) =>
      ['text', 'background'].map((slot) => e.row(slot).props('source'))
    expect(said(light)).toEqual(['set', 'generated'])
    expect(said(dark)).toEqual(['generated', 'set'])
    expect(light.w.text()).toContain('tokens.source.generated')
    expect(dark.row('background').text()).toContain('tokens.useShort.generated')
    expect(light.w.text()).toContain('tokens.all {"count":42,"set":1}')
    expect(dark.w.text()).toContain('tokens.all {"count":42,"set":2}')
  })

  it('sets one colour, also to the value it already had', () => {
    const { row, lastTheme } = editor(made)
    const value = made.tokens.colors!.surface!
    row('surface').vm.$emit('change', value)
    expect(lastTheme().source?.overrides.light).toEqual({ text: '#333333', surface: value })
  })

  it('puts one colour back to the generated one, and leaves dark alone', () => {
    const { row, lastTheme } = editor(made)
    row('text').vm.$emit('reset')
    expect(lastTheme()).toEqual(
      finishTheme({
        seeds: { primary: '#0059b3' },
        overrides: { light: {}, dark: made.source!.overrides.dark },
      }),
    )
  })

  it('asks with the number before it clears dark, and leaves light, fonts and corners', async () => {
    const theme = { ...made, tokens: { ...made.tokens, radius: { md: '9px' } } }
    const { w, press, lastTheme } = editor(theme, { mode: 'dark' })
    await press('tokens.clearDark.generated')
    expect(w.emitted('update:modelValue')).toBeUndefined()
    const question = w.findComponent({ name: 'GTConfirmDialog' })
    expect(question.props()).toMatchObject({
      open: true,
      message: 'tokens.clearDark.body {"count":2}',
    })
    question.vm.$emit('confirm')
    expect(lastTheme().source?.overrides).toEqual({ light: { text: '#333333' }, dark: {} })
    expect(lastTheme().tokens.radius).toEqual({ md: '9px' })
  })

  it('has nothing to clear when no dark colour is set', () => {
    const { w } = editor(
      finishTheme({ seeds: { primary: '#0059b3' }, overrides: { light: {}, dark: {} } }),
      { mode: 'dark' },
    )
    expect(w.text()).not.toContain('tokens.clearDark')
  })
})

describe('a colour that is hard to read', () => {
  it('gets the nearest one that can be read with one press, and it counts as set', async () => {
    const { w, row, last } = editor({ colors: { ...light.colors, text: '#999999' } } as Tokens)
    const fix = row('text').props('contrast')!.fix!
    await row('text').find('[aria-label^="contrast.useFixFor"]').trigger('click')
    expect(last().colors?.text).toBe(fix)
    await w.setProps({ modelValue: { tokens: last(), source: null } })
    expect(row('text').props()).toMatchObject({ source: 'set', contrast: { poor: false } })
  })

  it('says which other colour to change when none can be read', () => {
    // No text can be read on both a black page and a white surface.
    const { row } = editor({
      colors: { text: '#777777', background: '#000000', surface: '#ffffff', secondary: '#777777' },
    } as Tokens)
    expect(row('text').props('contrast')!.fix).toBeNull()
    expect(row('text').text()).toContain('contrast.changeOther')
  })
})

describe('a brand from before brand colours', () => {
  it('changes nothing until the new theme is accepted', async () => {
    const { w, press } = editor(light)
    await press('makeTheme.action')
    const panel = w.findComponent({ name: 'MakeTheme' })
    expect(w.emitted('update:modelValue')).toBeUndefined()
    panel.vm.$emit('cancel')
    await nextTick()
    expect(w.findComponent({ name: 'MakeTheme' }).exists()).toBe(false)
    expect(w.emitted('update:modelValue')).toBeUndefined()
    await press('makeTheme.action')
    const made = finishTheme({ seeds: { primary: '#0059b3' }, overrides: { light: {}, dark: {} } })
    w.findComponent({ name: 'MakeTheme' }).vm.$emit('accept', made)
    expect(w.emitted('update:modelValue')).toEqual([[made]])
  })

  it('is not offered to someone who may only look', () => {
    expect(editor(light, { canEdit: false }).w.text()).not.toContain('makeTheme')
  })
})
