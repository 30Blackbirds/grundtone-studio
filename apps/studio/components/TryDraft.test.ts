// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { Suspense, computed, defineComponent, h, ref } from 'vue'
import { uiStubs } from '../tests/helpers/ui-stubs'
import { useApiKeys } from '../composables/useApiKeys'
import { CHECK_EVERY_MS, useKeyActivity } from '../composables/useKeyActivity'
import ConnectCode from './ConnectCode.vue'
import KeyDialog from './KeyDialog.vue'
import NewKeyNotice from './NewKeyNotice.vue'
import TryDraft from './TryDraft.vue'

vi.stubGlobal('useAsyncData', async (_key: unknown, fn: () => Promise<unknown>) => {
  const data = ref(await fn())
  return { data, refresh: async () => void (data.value = await fn()) }
})
vi.stubGlobal('useApiKeys', useApiKeys)
vi.stubGlobal('useKeyActivity', useKeyActivity)
vi.stubGlobal('useRequestHeaders', () => ({}))
vi.stubGlobal('useCdnBase', () => computed(() => 'https://studio.example'))
vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
  locale: ref('en'),
}))

const key = (over: object = {}) => ({
  id: 'k1',
  name: 'Black Dog shop, test',
  keyPrefix: 'pk_test_abc',
  keyType: 'publishable',
  appKind: 'website',
  environment: 'test',
  allowedOrigins: ['acme.com'],
  rateLimit: 1000,
  lastUsedAt: null,
  revokedAt: null,
  createdAt: '2026-05-19T08:00:00Z',
  ...over,
})
const NOTHING = { lastUsedAt: null, domain: null, refused: false }
const ASKED = { lastUsedAt: '2026-12-30T10:00:05Z', domain: 'acme.com', refused: false }

let keys: ReturnType<typeof key>[]
let activity: (id: string) => unknown
const asked: string[] = []
vi.stubGlobal('$fetch', async (url: string, opts?: { method?: string }) => {
  if (opts?.method === 'PATCH') {
    keys = [key((opts as { body: object }).body)]
    return keys[0]
  }
  if (opts?.method === 'POST') {
    keys = [key({ id: 'k9', name: 'New' }), ...keys]
    return { id: 'k9', keyType: 'publishable', plaintext: 'pk_test_whole' }
  }
  const id = url.match(/api-keys\/(\w+)\/activity$/)?.[1]
  if (!id) return keys
  asked.push(id)
  return await activity(id)
})

const CodeBlock = defineComponent({
  name: 'CodeBlock',
  props: ['code'],
  template: `<pre>{{ code }}</pre>`,
})

enableAutoUnmount(afterEach)
async function open(props: object = {}) {
  const w = mount(
    {
      render: () =>
        h(Suspense, null, {
          default: () =>
            h(TryDraft, {
              projectId: 'p1',
              base: '/b',
              hasDraft: true,
              unsaved: false,
              liveVersion: 3,
              ...props,
            }),
        }),
    },
    { global: { components: { ...uiStubs, ConnectCode, KeyDialog, NewKeyNotice, CodeBlock } } },
  )
  await flushPromises()
  return {
    w,
    status: () => w.find('[role="status"]').text(),
    code: () => w.find('pre').text(),
    make: async () => {
      await w
        .findAll('button')
        .find((b) => b.text() === 'tryDraft.make')!
        .trigger('click')
      w.findComponent({ name: 'GTInput' }).vm.$emit('update:modelValue', 'New')
      await w.find('form').trigger('submit')
      await flushPromises()
    },
  }
}
const wait = async () => {
  await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS)
  await flushPromises()
}
let hidden = false
Object.defineProperty(document, 'hidden', { get: () => hidden })

beforeEach(() => {
  vi.useFakeTimers()
  hidden = false
  keys = [key()]
  activity = () => NOTHING
  asked.length = 0
})
afterEach(() => vi.useRealTimers())

describe('the key and the code', () => {
  it('starts with making a key when there is no test key for an app', async () => {
    keys = [
      key({ environment: 'live' }),
      key({ id: 'k2', keyType: 'secret' }),
      key({ id: 'k3', revokedAt: '2026-05-20T08:00:00Z' }),
    ]
    const { w, make, code, status } = await open()
    expect(w.text()).toContain('tryDraft.noKeys')
    expect(w.find('pre').exists()).toBe(false)
    expect(asked).toEqual([])

    await make()
    expect(w.find('[data-gt="GTCopyBox"]').text()).toContain('pk_test_whole')
    expect(code()).toBe(
      '<link rel="stylesheet"\n      href="https://studio.example/k/pk_test_whole/tokens.css" />',
    )
    expect(status()).toContain('tryDraft.waiting')
  })

  it('says where the key goes when it is not known in full', async () => {
    const { w, code } = await open()
    expect(code()).toContain('/k/install.keyPlace/tokens.css')
    expect(code()).not.toContain('pk_test_abc')
    expect(w.text()).toContain('acme.com')
  })

  it('the code fits the kind of app', async () => {
    keys = [key({ appKind: 'react' })]
    const { w, code } = await open()
    expect(code()).toContain('RootLayout')
    expect(w.text()).toContain('install.steps.next')
  })

  it('can add the site that was refused', async () => {
    const { w } = await open()
    await w
      .findAll('button')
      .find((b) => b.text() === 'tryDraft.edit')!
      .trigger('click')
    w.findComponent({ name: 'GTTextarea' }).vm.$emit('update:modelValue', 'acme.com\nacme.dk')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain('acme.com, acme.dk')
  })

  it('goes back to the place for a key when another key is chosen', async () => {
    const { w, make, code } = await open()
    await make()
    expect(code()).toContain('pk_test_whole')
    w.findComponent({ name: 'GTSelect' }).vm.$emit('update:modelValue', 'k1')
    await flushPromises()
    expect(code()).not.toContain('pk_test_whole')
    expect(asked.at(-1)).toBe('k1')
  })
})

describe('what an app gets', () => {
  it.each([
    [{ unsaved: true }, 'tryDraft.unsaved'],
    [{ hasDraft: false }, 'tryDraft.noDraft {"version":3}'],
    [{ hasDraft: false, liveVersion: null }, 'tryDraft.nothing'],
  ])('%j', async (props, text) => {
    expect((await open(props)).w.text()).toContain(text)
  })
})

describe('has the app asked', () => {
  it('waits, and then says when and from where, without a reload', async () => {
    const { status } = await open()
    expect(status()).toContain('tryDraft.waiting')
    activity = () => ASKED
    await wait()
    expect(status()).toContain('tryDraft.asked')
    expect(status()).toMatch(/Dec 30, 2026.*:05.*acme\.com/)
  })

  it('names a site that was refused', async () => {
    activity = () => ({ ...ASKED, domain: 'acme.dk', refused: true })
    expect((await open()).status()).toContain('tryDraft.refused {"domain":"acme.dk"}')
  })

  it('says it when it cannot check, keeps the key and the code, and tries again', async () => {
    const { w, status } = await open()
    activity = () => Promise.reject(new Error('down'))
    await wait()
    expect(status()).toContain('tryDraft.failing')
    expect(w.find('pre').exists()).toBe(true)
    expect(w.text()).toContain('Black Dog shop, test')
    activity = () => ASKED
    await wait()
    expect(status()).toContain('tryDraft.asked')
  })

  it('looks for the keys again when somebody stopped this one', async () => {
    const { w } = await open()
    keys = []
    activity = () => Promise.reject(Object.assign(new Error('gone'), { statusCode: 404 }))
    await wait()
    expect(w.text()).toContain('tryDraft.noKeys')
    asked.length = 0
    await wait()
    expect(asked).toEqual([])
  })

  it('does not ask while the page is out of view, and asks at once when it is back', async () => {
    await open()
    hidden = true
    await wait()
    await wait()
    expect(asked).toHaveLength(1)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(asked).toHaveLength(2)
  })

  it('stops asking when the page is left', async () => {
    const { w } = await open()
    w.unmount()
    await wait()
    expect(asked).toHaveLength(1)
  })

  it('does not show a late answer about another key', async () => {
    keys = [key(), key({ id: 'k2', name: 'Other' })]
    let late: (v: unknown) => void = () => {}
    activity = (id) => (id === 'k1' ? new Promise((r) => (late = r)) : NOTHING)
    const { w, status } = await open()
    w.findComponent({ name: 'GTSelect' }).vm.$emit('update:modelValue', 'k2')
    await flushPromises()
    late(ASKED)
    await flushPromises()
    expect(status()).toContain('tryDraft.waiting')
  })
})
