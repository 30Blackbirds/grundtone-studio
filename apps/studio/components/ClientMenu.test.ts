// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { uiStubs } from '../tests/helpers/ui-stubs'
import ClientMenu from './ClientMenu.vue'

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
  vi.stubGlobal('useI18n', () => ({
    t: (k: string, p?: { name: string }) => (p ? `${k}(${p.name})` : k),
  }))
  vi.stubGlobal('useToast', () => ({ success }))
  vi.stubGlobal('$fetch', send)
})

const open = (canDelete = true) =>
  mount(ClientMenu, {
    props: { client: { id: 'c1', name: 'Perron Nord' }, orgId: 'org-1', canDelete },
    global: { components: { ...uiStubs, GTOverflowMenu } },
  })
type Menu = ReturnType<typeof open>
const field = (menu: Menu) => menu.findComponent(GTInput)
async function rename(menu: Menu, name: string) {
  await menu.find('[data-item=rename]').trigger('click')
  field(menu).vm.$emit('update:modelValue', name)
  await flushPromises()
  await menu.find('form').trigger('submit')
  await flushPromises()
}

describe('the menu of a client', () => {
  it('renames it', async () => {
    const menu = open()
    await menu.find('[data-item=rename]').trigger('click')
    expect(field(menu).props('modelValue')).toBe('Perron Nord')
    await rename(menu, 'Perron Syd')
    expect(send).toHaveBeenCalledExactlyOnceWith('/api/orgs/org-1/clients/c1', {
      method: 'PATCH',
      body: { name: 'Perron Syd' },
    })
    expect(success).toHaveBeenCalledWith('clients.rename.done')
    expect(menu.emitted('changed')).toHaveLength(1)
    expect(menu.find('[role=dialog]').exists()).toBe(false)
  })

  it('needs a name', async () => {
    const menu = open()
    await rename(menu, ' ')
    expect(field(menu).props('errorText')).toBe('clients.nameMissing')
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    [{ data: { data: { code: 'client_name_taken' } } }, 'errors.client_name_taken'],
    [new Error('down'), 'clients.rename.failed'],
  ])('stays open and says why it was not renamed', async (failure, text) => {
    send.mockRejectedValue(failure)
    const menu = open()
    await rename(menu, 'Havnekompagniet')
    expect(menu.find('[role=dialog]').text()).toContain(text)
    expect(menu.emitted('changed')).toBeUndefined()
  })

  it('deletes it, for people who may', async () => {
    expect(open(false).find('[data-item=delete]').exists()).toBe(false)
    const menu = open()
    await menu.find('[data-item=delete]').trigger('click')
    await menu.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(send).toHaveBeenCalledExactlyOnceWith('/api/orgs/org-1/clients/c1', { method: 'DELETE' })
    expect(success).toHaveBeenCalledWith('clients.delete.done(Perron Nord)')
    expect(menu.emitted('changed')).toHaveLength(1)
  })

  it('says when somebody gave it a brand meanwhile', async () => {
    send.mockRejectedValue({ data: { data: { code: 'client_not_empty' } } })
    const menu = open()
    await menu.find('[data-item=delete]').trigger('click')
    await menu.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(menu.find('[role=alertdialog]').text()).toContain('errors.client_not_empty')
    expect(menu.emitted('changed')).toBeUndefined()
  })
})
