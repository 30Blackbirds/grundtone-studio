// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { Tokens } from '~~/server/lib/tokens'
import TokenColorRow from './TokenColorRow.vue'
import TokenEditor from './TokenEditor.vue'

vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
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

function editor(modelValue: Tokens, props = {}) {
  const w = mount(TokenEditor, {
    props: { modelValue, projectId: 'p1', canEdit: true, ...props },
    global: {
      components: {
        TokenColorRow,
        TokenColorField,
        GTInput,
        BrandAssetsSection: leaf('BrandAssetsSection', ['modelValue', 'part']),
        GTAlert: { props: ['heading'], template: '<b class="alert">{{ heading }}</b>' },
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
  const last = () => w.emitted('update:modelValue')!.at(-1)![0] as Tokens
  return { w, press, rows, row, last, notice: () => w.find('[role=status]').text() }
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
    expect(w.text()).toContain('tokens.all {"count":42}')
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
    const onSurface = JSON.parse(row('text').text().split('contrast.poor ')[1]!)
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
    expect(w.findAll('.item').map((i) => i.text())[0]).toBe('tokens.font.heading: Rock')
  })
})
