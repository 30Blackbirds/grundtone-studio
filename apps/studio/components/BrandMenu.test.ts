// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { uiStubs } from '../tests/helpers/ui-stubs'
import BrandMenu from './BrandMenu.vue'
import RenameBrand from './RenameBrand.vue'

const GTOverflowMenu = defineComponent({
  name: 'GTOverflowMenu',
  props: ['items'],
  emits: ['select'],
  template: `<div><button v-for="i in items" :data-item="i.value" @click="$emit('select', i)">{{ i.label }}</button></div>`,
})
const { GTInput } = uiStubs
const send = vi.fn()
const success = vi.fn()

beforeEach(() => {
  send.mockReset().mockResolvedValue({})
  success.mockReset()
  vi.stubGlobal('useI18n', () => ({ t: (k: string) => k }))
  vi.stubGlobal('useToast', () => ({ success }))
  vi.stubGlobal('$fetch', send)
})

const open = () =>
  mount(BrandMenu, {
    props: { brand: { id: 'p1', name: 'Volbeat' } },
    global: {
      components: { ...uiStubs, GTOverflowMenu, RenameBrand },
      stubs: { GTIcon: true },
    },
  })
type Menu = ReturnType<typeof open>
const field = (menu: Menu) => menu.findComponent(GTInput)
async function save(menu: Menu, name?: string) {
  if (name !== undefined) field(menu).vm.$emit('update:modelValue', name)
  await flushPromises()
  await menu.find('form').trigger('submit')
  await flushPromises()
}

describe('rename in the menu of a brand', () => {
  it('starts with the name now, sends the new one, and says that keys stay', async () => {
    const menu = open()
    await menu.find('[data-item=rename]').trigger('click')
    expect(field(menu).props('modelValue')).toBe('Volbeat')
    expect(field(menu).props('helpText')).toBe('brandMenu.rename.help')
    await save(menu, 'Volbeat Shop')
    expect(send).toHaveBeenCalledExactlyOnceWith('/api/projects/p1', {
      method: 'PATCH',
      body: { name: 'Volbeat Shop' },
    })
    expect(menu.emitted('renamed')).toHaveLength(1)
    expect(success).toHaveBeenCalledWith('brandMenu.rename.done')
    expect(menu.find('[role=dialog]').exists()).toBe(false)
  })

  it('needs a name', async () => {
    const menu = open()
    await menu.find('[data-item=rename]').trigger('click')
    await save(menu, '  ')
    expect(field(menu).props('errorText')).toBe('newBrand.nameMissing')
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    [
      'at the field, when the name is taken',
      { data: { data: { code: 'name_taken' } } },
      'errors.name_taken',
    ],
    ['when the brand was deleted meanwhile', { statusCode: 404 }, 'brandMenu.gone'],
    ['when it is anything else', new Error('down'), 'brandMenu.rename.failed'],
  ])('stays open and says so %s', async (_when, failure, text) => {
    send.mockRejectedValue(failure)
    const menu = open()
    await menu.find('[data-item=rename]').trigger('click')
    await save(menu, 'Sort Sol')
    expect(menu.find('[role=dialog]').text()).toContain(text)
    expect(field(menu).props('modelValue')).toBe('Sort Sol')
    expect(menu.emitted('renamed')).toBeUndefined()
  })
})
