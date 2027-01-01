// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { uiStubs } from '../tests/helpers/ui-stubs'
import BrandMenu from './BrandMenu.vue'
import BrandLimit from './BrandLimit.vue'
import ClientPicker from './ClientPicker.vue'
import CopyBrand from './CopyBrand.vue'
import DeleteBrand from './DeleteBrand.vue'
import FontLicence from './FontLicence.vue'
import MoveBrand from './MoveBrand.vue'
import RenameBrand from './RenameBrand.vue'

const GTOverflowMenu = defineComponent({
  name: 'GTOverflowMenu',
  props: ['items'],
  emits: ['select'],
  template: `<div><button v-for="i in items" :data-item="i.value" @click="$emit('select', i)">{{ i.label }}</button></div>`,
})
const { GTInput, GTSelect } = uiStubs
const send = vi.fn()
const success = vi.fn()

beforeEach(() => {
  send.mockReset().mockResolvedValue({})
  success.mockReset()
  vi.stubGlobal('useI18n', () => ({
    t: (k: string, p?: { name: string; client?: string }) =>
      p ? `${k}(${p.name}${p.client ? `, ${p.client}` : ''})` : k,
  }))
  vi.stubGlobal('useToast', () => ({ success }))
  vi.stubGlobal('$fetch', send)
  vi.stubGlobal('useAppConfig', () => ({ studio: {} }))
})

const north = { id: 'c1', name: 'Perron Nord' }
const harbour = { id: 'c2', name: 'Havnekompagniet' }
const open = (
  more: {
    canDelete?: boolean
    canRename?: boolean
    canCopy?: boolean
    canMove?: boolean
    unsaved?: boolean
  } = {},
) =>
  mount(BrandMenu, {
    props: {
      brand: { id: 'p1', name: 'Volbeat', client: north },
      team: 'blackhearts',
      unsaved: false,
      canCopy: true,
      canMove: true,
      canRename: true,
      canDelete: true,
      ...more,
    },
    global: {
      components: {
        ...uiStubs,
        GTOverflowMenu,
        RenameBrand,
        MoveBrand,
        ClientPicker,
        CopyBrand,
        DeleteBrand,
        FontLicence,
        BrandLimit,
      },
      stubs: { GTIcon: true, NuxtLink: true },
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
  it('is not there without a role in the team, and the menu goes when nothing is left', () => {
    const menu = open({ canRename: false })
    expect(menu.find('[data-item=rename]').exists()).toBe(false)
    expect(menu.find('[data-item=copy]').exists()).toBe(true)
    const none = open({ canRename: false, canCopy: false, canMove: false, canDelete: false })
    expect(none.findComponent(GTOverflowMenu).exists()).toBe(false)
  })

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

describe('change client in the menu of a brand', () => {
  const select = (menu: Menu) => menu.findComponent(GTSelect)
  async function ask() {
    send.mockResolvedValueOnce({ clients: [harbour, north] })
    const menu = open()
    await menu.find('[data-item=client]').trigger('click')
    await flushPromises()
    return menu
  }
  async function choose(menu: Menu, value: string) {
    select(menu).vm.$emit('update:modelValue', value)
    await save(menu)
  }
  const put = () => send.mock.calls.filter(([, options]) => options?.method === 'PUT')

  it('is only there for people in the team', () => {
    expect(open({ canMove: false }).find('[data-item=client]').exists()).toBe(false)
  })

  it('starts with the client now, moves the brand, and says where it is', async () => {
    const menu = await ask()
    expect(send).toHaveBeenCalledWith('/api/brands', {
      query: { organizationSlug: 'blackhearts' },
    })
    expect(select(menu).props('modelValue')).toBe('c1')
    expect(menu.find('[role=dialog]').text()).toContain('brandMenu.client.body')
    send.mockResolvedValueOnce({ client: harbour })
    await choose(menu, 'c2')
    expect(put()).toEqual([
      ['/api/projects/p1/client', { method: 'PUT', body: { client: { id: 'c2' } } }],
    ])
    expect(success).toHaveBeenCalledWith('brandMenu.client.done(Volbeat, Havnekompagniet)')
    expect(menu.emitted('moved')).toHaveLength(1)
    expect(menu.find('[role=dialog]').exists()).toBe(false)
  })

  it('can take the brand away from its client', async () => {
    const menu = await ask()
    send.mockResolvedValueOnce({ client: null })
    await choose(menu, 'none')
    expect(put()[0]![1].body).toEqual({ client: null })
    expect(success).toHaveBeenCalledWith('brandMenu.client.doneNone(Volbeat)')
  })

  it('makes a new client, which needs a name', async () => {
    const menu = await ask()
    await choose(menu, 'new')
    expect(field(menu).props('errorText')).toBe('clients.nameMissing')
    expect(put()).toEqual([])
    send.mockResolvedValueOnce({ client: { name: 'Lygten' } })
    await save(menu, 'Lygten')
    expect(put()[0]![1].body).toEqual({ client: { name: 'Lygten' } })
  })

  it('stays open and says why it was not moved', async () => {
    const menu = await ask()
    send.mockRejectedValueOnce({ data: { data: { code: 'client_gone' } } })
    await choose(menu, 'c2')
    expect(menu.find('[role=dialog]').text()).toContain('errors.client_gone')
    expect(menu.emitted('moved')).toBeUndefined()
  })

  it('says that the clients did not come, and can try again', async () => {
    send.mockRejectedValueOnce(new Error('down'))
    const menu = open()
    await menu.find('[data-item=client]').trigger('click')
    await flushPromises()
    expect(menu.find('[role=dialog]').text()).toContain('clients.loadFailed')
    expect(select(menu).exists()).toBe(false)
    expect(menu.find('button[type=submit]').attributes('disabled')).toBeDefined()
    send.mockResolvedValueOnce({ clients: [north] })
    await menu.find('[data-gt=GTAlert] button').trigger('click')
    await flushPromises()
    expect(select(menu).props('modelValue')).toBe('c1')
  })
})

describe('delete in the menu of a brand', () => {
  const dialog = (menu: Menu) => menu.find('[role=alertdialog]')
  const yes = (menu: Menu) => menu.find('[data-confirm]')
  async function ask(typed = 'Volbeat') {
    const menu = open()
    await menu.find('[data-item=delete]').trigger('click')
    field(menu).vm.$emit('update:modelValue', typed)
    await flushPromises()
    return menu
  }

  it('is only there for people who may', () => {
    expect(open({ canDelete: false }).find('[data-item=delete]').exists()).toBe(false)
  })

  it('needs the name of the brand', async () => {
    expect(yes(await ask('volbeat')).attributes('disabled')).toBeDefined()
    expect(yes(await ask(' Volbeat ')).attributes('disabled')).toBeUndefined()
  })

  it('says what is lost, deletes, and says that it is gone', async () => {
    const menu = await ask()
    expect(dialog(menu).text()).toContain('brandMenu.delete.apps')
    await yes(menu).trigger('click')
    await flushPromises()
    expect(send).toHaveBeenCalledExactlyOnceWith('/api/projects/p1', {
      method: 'DELETE',
      body: { name: 'Volbeat' },
    })
    expect(success).toHaveBeenCalledWith('brandMenu.delete.done(Volbeat)')
    expect(menu.emitted('deleted')).toHaveLength(1)
  })

  it('is done too when somebody else was faster', async () => {
    send.mockRejectedValue({ statusCode: 404 })
    const menu = await ask()
    await yes(menu).trigger('click')
    await flushPromises()
    expect(menu.emitted('deleted')).toHaveLength(1)
  })

  it.each([
    [{ statusCode: 400, data: { data: { code: 'wrong_name' } } }, 'errors.wrong_name'],
    [new Error('down'), 'brandMenu.delete.failed'],
  ])('stays open and says why it was not deleted', async (failure, text) => {
    send.mockRejectedValue(failure)
    const menu = await ask()
    await yes(menu).trigger('click')
    await flushPromises()
    expect(dialog(menu).text()).toContain(text)
    expect(menu.emitted('deleted')).toBeUndefined()
  })
})

describe('copy in the menu of a brand', () => {
  const own = (family: string) => ({ source: 'custom', family, files: { 400: 'f' }, fallbacks: [] })
  const stored = (slots: object) => ({ draft: null, active: { tokens: { typography: { slots } } } })
  async function ask(config: object = stored({}), more: object = {}) {
    send.mockResolvedValueOnce(config)
    const menu = open(more)
    await menu.find('[data-item=copy]').trigger('click')
    await flushPromises()
    return menu
  }
  const ticks = (menu: Menu) => menu.findAllComponents(FontLicence)
  const posted = () => send.mock.calls.filter(([, options]) => options?.method === 'POST')

  it('is only there for people who may make a brand', () => {
    expect(open({ canCopy: false }).find('[data-item=copy]').exists()).toBe(false)
  })

  it('suggests a name, says what comes with it, and goes to the copy', async () => {
    const menu = await ask()
    expect(field(menu).props('modelValue')).toBe('brandMenu.copy.suggestion(Volbeat)')
    expect(menu.find('[role=dialog]').text()).toContain('brandMenu.copy.body')
    expect(menu.text()).not.toContain('brandMenu.copy.unsaved')
    expect(ticks(menu)).toHaveLength(0)
    send.mockResolvedValueOnce({ name: 'Outlet', slug: 'outlet' })
    await save(menu, 'Outlet')
    expect(posted()).toEqual([
      ['/api/projects/p1/copy', { method: 'POST', body: { name: 'Outlet' } }],
    ])
    expect(success).toHaveBeenCalledWith('brandMenu.copy.done(Outlet)')
    expect(menu.emitted('copied')).toEqual([['outlet']])
  })

  it('says that changes that are not saved stay behind', async () => {
    expect((await ask(stored({}), { unsaved: true })).text()).toContain('brandMenu.copy.unsaved')
  })

  it('asks for the licence of each own font of the draft, and only of those', async () => {
    const menu = await ask({
      draft: { tokens: { typography: { slots: { heading: own('Asp'), body: own('Sol') } } } },
      active: { tokens: { typography: { slots: { heading: own('Old') } } } },
    })
    expect(ticks(menu)).toHaveLength(2)
    ticks(menu)[0]!.vm.$emit('update:modelValue', true)
    await save(menu)
    expect(posted()).toEqual([])
    expect(menu.text()).toContain('brandMenu.copy.licenceMissing')
    ticks(menu)[1]!.vm.$emit('update:modelValue', true)
    await save(menu)
    expect(posted()[0]![1].body.fontLicence).toEqual({
      version: 'studio-font-licence-1.0',
      acceptedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    })
  })

  it('asks once for a font used in both places, and never for one from the list', async () => {
    expect(ticks(await ask(stored({ heading: own('Asp'), body: own('Asp') })))).toHaveLength(1)
    expect(ticks(await ask(stored({ body: { source: 'curated', family: 'Inter' } })))).toHaveLength(
      0,
    )
  })

  it.each([
    [{ statusCode: 409, data: { data: { code: 'name_taken' } } }, 'errors.name_taken'],
    [{ statusCode: 403, data: { data: { code: 'quota_exceeded', limit: 3 } } }, 'limit.ask'],
    [{ statusCode: 502, data: { data: { code: 'copy_failed' } } }, 'errors.copy_failed'],
    [{ statusCode: 404 }, 'brandMenu.gone'],
    [new Error('down'), 'brandMenu.copy.failed'],
  ])('stays open and says why it was not copied', async (failure, text) => {
    const menu = await ask()
    send.mockRejectedValueOnce(failure)
    await save(menu, 'Outlet')
    expect(menu.find('[role=dialog]').text()).toContain(text)
    expect(menu.emitted('copied')).toBeUndefined()
  })

  it('sends nothing without a name, or before it knows the fonts', async () => {
    const menu = await ask()
    await save(menu, ' ')
    expect(menu.text()).toContain('newBrand.nameMissing')
    send.mockRejectedValueOnce(new Error('down'))
    const blind = open()
    await blind.find('[data-item=copy]').trigger('click')
    await flushPromises()
    await save(blind, 'Outlet')
    expect(blind.text()).toContain('brandMenu.copy.failed')
    expect(posted()).toEqual([])
  })
})
