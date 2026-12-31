// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { Suspense, defineComponent, h, ref } from 'vue'
import { uiStubs } from '../tests/helpers/ui-stubs'
import { useApiKeys } from '../composables/useApiKeys'
import { APP_KINDS } from '../utils/app-kinds'
import ApiKeyManager from './ApiKeyManager.vue'
import KeyDialog from './KeyDialog.vue'
import NewKeyNotice from './NewKeyNotice.vue'

const request = vi.fn()
vi.stubGlobal('$fetch', (...args: unknown[]) => request(...args))
vi.stubGlobal('useAsyncData', async (_key: unknown, fn: () => Promise<unknown>) => {
  const data = ref(await fn())
  return { data, refresh: async () => void (data.value = await fn()) }
})
vi.stubGlobal('useApiKeys', useApiKeys)
const said: string[] = []
vi.stubGlobal('useToast', () => ({ success: (text: string) => said.push(text) }))
vi.stubGlobal('useRequestHeaders', () => ({}))
vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
  locale: ref('en'),
}))

const InstallSnippet = defineComponent({
  name: 'InstallSnippet',
  props: ['apiKey', 'kind', 'draft', 'publishPath'],
  template: `<div data-snippet :data-kind="kind" :data-draft="draft" :data-publish="publishPath">{{ apiKey }}</div>`,
})

const key = (over: object = {}) => ({
  id: 'k1',
  name: null,
  keyPrefix: 'pk_live_abc',
  keyType: 'publishable',
  appKind: 'website',
  environment: 'live',
  allowedOrigins: ['acme.com'],
  rateLimit: 1000,
  lastUsedAt: null,
  revokedAt: null,
  createdAt: '2026-05-19T08:00:00Z',
  ...over,
})

const kindsOffered = (w: { findAllComponents: ReturnType<typeof mount>['findAllComponents'] }) =>
  (w.findAllComponents({ name: 'GTSelect' })[0]!.props('options') as { value: string }[]).map(
    (o) => o.value,
  )

let keys: unknown[]
let onWrite: () => unknown
const writes = () => request.mock.calls.filter(([, o]) => o?.method)

async function open(canManage = true, published = true) {
  const w = mount(
    {
      render: () =>
        h(Suspense, null, {
          default: () => h(ApiKeyManager, { projectId: 'p1', canManage, base: '/b', published }),
        }),
    },
    { global: { components: { ...uiStubs, KeyDialog, NewKeyNotice, InstallSnippet } } },
  )
  await flushPromises()
  const press = async (label: string) => {
    await w
      .findAll('button')
      .find((b) => b.text().startsWith(label))!
      .trigger('click')
    await flushPromises()
  }
  const set = async (name: string, value: string, at = 0) => {
    w.findAllComponents({ name })[at]!.vm.$emit('update:modelValue', value)
    await flushPromises()
  }
  const submit = async () => {
    await w.find('form').trigger('submit')
    await flushPromises()
  }
  const create = async () => {
    await press('apiKeys.create')
    await set('GTInput', 'Black Dog shop')
  }
  return { w, press, set, submit, create }
}

beforeEach(() => {
  keys = [key()]
  onWrite = () => ({ keyType: 'publishable', appKind: 'vue', plaintext: 'pk_live_abc_full' })
  request.mockReset()
  request.mockImplementation(async (_url: string, opts?: { method?: string }) =>
    opts?.method ? onWrite() : keys,
  )
})

describe('the list', () => {
  it('shows what the key is for, where it works, when it was made and used', async () => {
    const { w } = await open()
    const row = w.find('table tr').text()
    for (const text of [
      'pk_live_abc…',
      'appKinds.website.label',
      'apiKeys.envLive',
      'acme.com',
      '"n":1000',
      'apiKeys.neverUsed',
      'May 19, 2026',
    ]) {
      expect(row).toContain(text)
    }
  })

  it('says it when a key works on every site, and that a server key is not for browsers', async () => {
    keys = [
      key({ allowedOrigins: [], appKind: 'react' }),
      key({ id: 'k2', keyType: 'secret', appKind: null }),
    ]
    const { w } = await open()
    const rows = w.findAll('table tr').map((r) => r.text())
    expect(rows[0]).toContain('apiKeys.anyOrigin')
    expect(rows[0]).toContain('appKinds.react.label')
    expect(rows[1]).toContain('appKinds.server.label')
    expect(rows[1]).toContain('apiKeys.domainsServer')
    expect(rows[1]).not.toContain('apiKeys.rateLimitBadge')
  })

  it('has stopped keys in a list of their own, with the day', async () => {
    keys = [key(), key({ id: 'k2', keyPrefix: 'pk_live_old', revokedAt: '2026-05-21T10:00:00Z' })]
    const { w } = await open()
    expect(w.find('table').text()).not.toContain('pk_live_old')
    expect(w.find('ul.brand-lines').text()).toMatch(/pk_live_old.*May 21, 2026/)
  })

  it('shows the name, with the start of the key to tell two of the same name apart', async () => {
    keys = [key({ name: 'Black Dog shop' })]
    const { w } = await open()
    expect(w.find('table tr').text()).toMatch(/Black Dog shop.*pk_live_abc…/)
  })
})

describe('making a key', () => {
  it('sends what was chosen, and shows the whole key once, also in the code', async () => {
    const { w, submit, create } = await open()
    await create()
    await submit()
    expect(writes()).toEqual([
      [
        '/api/projects/p1/api-keys',
        {
          method: 'POST',
          body: {
            name: 'Black Dog shop',
            environment: 'live',
            keyType: 'publishable',
            appKind: 'website',
            allowedOrigins: [],
            rateLimit: 1000,
          },
        },
      ],
    ])
    expect(w.find('[role="dialog"]').exists()).toBe(false)
    expect(w.find('[data-gt="GTCopyBox"]').text()).toContain('pk_live_abc_full')
    expect(w.findAll('[data-snippet]').map((s) => s.text())).toEqual(['pk_live_abc_full'])
    // Known before the list has the new app.
    expect(w.find('[data-snippet]').attributes('data-kind')).toBe('vue')
  })

  it('shows how to connect the kind that was chosen, also when it is changed afterwards', async () => {
    onWrite = () => {
      keys = [key({ id: 'k9', name: 'Shop', appKind: 'vue' })]
      return { id: 'k9', keyType: 'publishable', appKind: 'vue', plaintext: 'pk_live_abc_full' }
    }
    const { w, press, set, submit, create } = await open()
    await create()
    await set('GTSelect', 'vue')
    await submit()
    expect(writes()[0]![1].body.appKind).toBe('vue')
    const kind = () => w.find('[data-snippet]').attributes('data-kind')
    expect(kind()).toBe('vue')

    onWrite = () => (keys = [key({ id: 'k9', name: 'Shop', appKind: 'react' })])
    await press('apiKeys.edit')
    await set('GTSelect', 'react')
    await submit()
    expect(kind()).toBe('react')
    expect(w.find('[data-snippet]').text()).toBe('pk_live_abc_full')
  })

  it('needs a name of at most 60 characters', async () => {
    const { w, press, set, submit } = await open()
    await press('apiKeys.create')
    expect(w.text()).not.toContain('apiKeys.nameNeeded')
    for (const wrong of ['  ', 'x'.repeat(61)]) {
      await set('GTInput', wrong)
      await submit()
      expect(w.text()).toContain('apiKeys.nameNeeded {"max":60}')
    }
    expect(writes()).toHaveLength(0)
    await set('GTInput', ` ${'x'.repeat(60)} `)
    await submit()
    expect(writes()[0]![1].body.name).toBe('x'.repeat(60))
  })

  it('an editor makes test keys for apps, and is not offered any other', async () => {
    const { w, submit, create } = await open(false)
    expect(w.text()).toContain('apiKeys.testOnly')
    await create()
    expect(kindsOffered(w)).toEqual(APP_KINDS)
    expect(w.findAllComponents({ name: 'GTSelect' })).toHaveLength(1)
    await submit()
    expect(writes()[0]![1].body).toMatchObject({ environment: 'test', keyType: 'publishable' })
  })

  it('names a domain that can never match, and does not make the key', async () => {
    const { w, set, submit, create } = await open()
    await create()
    await set('GTTextarea', 'acme.com\nacme.com/shop')
    expect(w.find('em').text()).toBe('')
    await submit()
    expect(w.text()).toContain('apiKeys.domainWrong {"domain":"acme.com/shop"}')
    expect(writes()).toHaveLength(0)
    await set('GTTextarea', 'https://acme.com/')
    await submit()
    expect(writes()[0]![1].body.allowedOrigins).toEqual(['acme.com'])
  })

  it('refuses more than 20 domains', async () => {
    const { w, set, submit, create } = await open()
    await create()
    await set('GTTextarea', Array.from({ length: 21 }, (_, i) => `a${i}.dk`).join('\n'))
    await submit()
    expect(w.text()).toContain('apiKeys.domainsTooMany')
    expect(writes()).toHaveLength(0)
  })

  it('a server key has no domains and is never put in code for an app', async () => {
    onWrite = () => ({ keyType: 'secret', appKind: null, plaintext: 'sk_live_full' })
    const { w, set, submit, create } = await open()
    await create()
    await set('GTTextarea', 'not a domain/')
    expect(kindsOffered(w)).toEqual([...APP_KINDS, 'server'])
    await set('GTSelect', 'server')
    expect(w.find('form').text()).toContain('appKinds.server.help')
    await submit()
    expect(writes()[0]![1].body).toMatchObject({ keyType: 'secret', allowedOrigins: [] })
    expect(writes()[0]![1].body).not.toHaveProperty('appKind')
    expect(w.text()).toContain('sk_live_full')
    expect(w.findAll('[data-snippet]').map((s) => s.text())).toEqual([''])
    expect(w.find('[data-snippet]').attributes('data-kind')).toBeUndefined()
  })

  it('says it when the key could not be made, and keeps the form', async () => {
    onWrite = () => {
      throw new Error('down')
    }
    const { w, submit, create } = await open()
    await create()
    await submit()
    expect(w.find('[role="dialog"]').text()).toContain('apiKeys.createFailed')
  })

  it('asks once before a key that was not copied is gone', async () => {
    const { w, press, submit, create } = await open()
    await create()
    await submit()
    await press('apiKeys.dismiss')
    expect(w.text()).toContain('pk_live_abc_full')
    await press('apiKeys.keepOpen')
    expect(w.text()).toContain('pk_live_abc_full')
    await press('apiKeys.dismiss')
    await w.find('[data-confirm]').trigger('click')
    expect(w.text()).not.toContain('pk_live_abc_full')
  })

  it('does not ask when it was copied', async () => {
    const { w, press, submit, create } = await open()
    await create()
    await submit()
    w.findComponent({ name: 'GTCopyBox' }).vm.$emit('copied')
    await press('apiKeys.dismiss')
    expect(w.text()).not.toContain('pk_live_abc_full')
  })
})

describe('last used', () => {
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()
  it.each([
    ['live', 0.5, 'apiKeys.usedLastHour'],
    ['live', 3, 'apiKeys.usedAbout {"when":"3 hr. ago"}'],
    ['test', 0.5, '30 min. ago'],
  ])('a %s key %s hours ago: %s', async (environment, hours, text) => {
    keys = [key({ environment, lastUsedAt: ago(hours) })]
    const { w } = await open()
    expect(w.find('[data-col="lastUsed"]').text()).toBe(text)
  })
})

describe('changing a key', () => {
  const edit = async (over: object = {}) => {
    keys = [key({ name: 'Black Dog shop', ...over })]
    const page = await open()
    await page.press('apiKeys.edit')
    return page
  }

  it('starts with what the key has, and sends only the name, the kind and the domains', async () => {
    const { w, set, submit } = await edit({ appKind: 'vue' })
    const value = (name: string) => w.findComponent({ name }).props('modelValue')
    expect([value('GTSelect'), value('GTInput'), value('GTTextarea')]).toEqual([
      'vue',
      'Black Dog shop',
      'acme.com',
    ])
    expect(w.findAllComponents({ name: 'GTSelect' })).toHaveLength(1)
    // A key for an app never becomes a server key, or the other way.
    expect(kindsOffered(w)).toEqual(APP_KINDS)
    expect(w.findAllComponents({ name: 'GTInput' })).toHaveLength(1)

    await set('GTSelect', 'react')
    await set('GTInput', 'Second shop')
    await set('GTTextarea', 'acme.com\n*.acme.com')
    await submit()
    expect(writes()).toEqual([
      [
        '/api/projects/p1/api-keys/k1',
        {
          method: 'PATCH',
          body: {
            name: 'Second shop',
            appKind: 'react',
            allowedOrigins: ['acme.com', '*.acme.com'],
          },
        },
      ],
    ])
    expect(w.find('[role="dialog"]').exists()).toBe(false)
  })

  it('a server key has a name only, and an old key gets one', async () => {
    const { w, set, submit } = await edit({ name: null, keyType: 'secret', appKind: null })
    expect(w.findComponent({ name: 'GTTextarea' }).exists()).toBe(false)
    expect(w.findComponent({ name: 'GTSelect' }).exists()).toBe(false)
    await submit()
    expect(w.text()).toContain('apiKeys.nameNeeded')
    await set('GTInput', 'Nightly build')
    await submit()
    expect(writes()[0]![1].body).toEqual({ name: 'Nightly build' })
  })

  it('says it when it was not changed, and keeps the form', async () => {
    onWrite = () => {
      throw new Error('down')
    }
    const { w, submit } = await edit()
    await submit()
    expect(w.find('[role="dialog"]').text()).toContain('apiKeys.editFailed')
  })

  it('making a key afterwards starts empty', async () => {
    const { w, press } = await edit({ appKind: 'vue' })
    await press('app.cancel')
    await press('apiKeys.create')
    expect(w.findComponent({ name: 'GTInput' }).props('modelValue')).toBe('')
    expect(w.findComponent({ name: 'GTSelect' }).props('modelValue')).toBe('website')
  })
})

describe('before anything is live', () => {
  const publish = (w: Awaited<ReturnType<typeof open>>['w']) =>
    w.find('[data-snippet]').attributes('data-publish')

  it('the code leads to publishing', async () => {
    expect(publish((await open(true, false)).w)).toBe('/b/publish')
    expect(publish((await open(true, true)).w)).toBeUndefined()
  })

  it('but not for a new test key, which gets the draft', async () => {
    onWrite = () => {
      keys = [key({ id: 'k9', environment: 'test' })]
      return { id: 'k9', keyType: 'publishable', plaintext: 'pk_test_full' }
    }
    const { w, create, submit } = await open(true, false)
    await create()
    await submit()
    expect(w.find('[data-snippet]').text()).toBe('pk_test_full')
    expect(w.find('[data-snippet]').attributes('data-draft')).toBe('true')
    expect(publish(w)).toBeUndefined()
  })
})

it('never puts the start of a stored key in the code, which would look ready and fail', async () => {
  const { w } = await open()
  expect(w.find('[data-snippet]').text()).toBe('')
})

describe('stopping a key', () => {
  it('names the key and its last use, and stops it only on yes', async () => {
    const { w, press } = await open()
    await press('apiKeys.revoke')
    const dialog = w.find('[role="alertdialog"]').text()
    expect(dialog).toContain('pk_live_abc')
    expect(dialog).toContain('apiKeys.neverUsed')
    expect(dialog).toContain('apiKeys.confirmRevokeCopies')
    await w.find('[data-cancel]').trigger('click')
    expect(writes()).toHaveLength(0)

    await press('apiKeys.revoke')
    await w.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(writes()).toEqual([['/api/projects/p1/api-keys/k1', { method: 'DELETE' }]])
    expect(w.find('[role="alertdialog"]').exists()).toBe(false)
  })

  it('stays open and says so when it fails', async () => {
    onWrite = () => {
      throw new Error('down')
    }
    const { w, press } = await open()
    await press('apiKeys.revoke')
    await w.find('[data-confirm]').trigger('click')
    await flushPromises()
    expect(w.find('[role="alertdialog"]').text()).toContain('apiKeys.revokeFailed')
  })
})
