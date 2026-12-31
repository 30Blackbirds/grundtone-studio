// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { uiStubs } from '../tests/helpers/ui-stubs'
import UsageCdn from './UsageCdn.vue'

const send = vi.fn()
const said = { success: vi.fn(), error: vi.fn() }
let address = 'https://cdn.example.test'

beforeEach(() => {
  vi.clearAllMocks()
  address = 'https://cdn.example.test'
  send.mockResolvedValue({})
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, v?: object) => (v ? `${key} ${Object.values(v).join('/')}` : key),
    locale: { value: 'en' },
  }))
  vi.stubGlobal('absoluteDate', (d: Date) => d.toISOString())
  vi.stubGlobal('useToast', () => said)
  vi.stubGlobal('useCdnBase', () => ref(address))
  vi.stubGlobal('useRequestURL', () => new URL('https://studio.example.test/x'))
  vi.stubGlobal('$fetch', send)
})

const part = (over: Partial<InstanceType<typeof UsageCdn>['$props']> = {}) =>
  mount(UsageCdn, {
    props: {
      orgId: 'org-1',
      counting: { cdn: true, cdnReadUntil: '2026-12-31T10:00:00.000Z' },
      answered: 96,
      clearedAt: null,
      canClear: true,
      ...over,
    },
    global: { components: uiStubs },
  })

describe('the CDN on the dashboard', () => {
  it('shows address, share and when it was cleared', () => {
    const text = part({ clearedAt: '2026-12-08T14:40:00.000Z' }).text()
    expect(text).toContain('cdn.example.test')
    expect(text).toContain('usage.cdn.ofCalls 96')
    expect(text).toContain('2026-12-08T14:40:00.000Z')
    expect(part().text()).toContain('usage.cdn.notInLog')
  })

  it('🔴 gives no share when the calls of the CDN are not counted', () => {
    const p = part({ counting: { cdn: true, cdnReadUntil: null }, answered: 0 })
    expect(p.text()).not.toContain('usage.cdn.answered')
  })

  it('clears, says so, and asks for the new time', async () => {
    const p = part()
    await p.get('button').trigger('click')
    await flushPromises()
    expect(send).toHaveBeenCalledExactlyOnceWith('/api/orgs/org-1/cdn/clear', { method: 'POST' })
    expect(said.success).toHaveBeenCalledWith('usage.cdn.done')
    expect(p.emitted('cleared')).toHaveLength(1)
  })

  it.each([
    [429, 'usage.cdn.tooSoon'],
    [502, 'usage.cdn.failed'],
    [403, 'usage.cdn.notStarted'],
    [undefined, 'usage.cdn.notStarted'],
  ])('says what went wrong for %s', async (statusCode, text) => {
    send.mockRejectedValue({ statusCode })
    const p = part()
    await p.get('button').trigger('click')
    await flushPromises()
    expect(said.error).toHaveBeenCalledWith(text)
    expect(p.emitted('cleared')).toBeUndefined()
    expect(p.get('button').attributes('disabled')).toBeUndefined()
  })

  it('has no button for others than an owner', () => {
    expect(part({ canClear: false }).find('button').exists()).toBe(false)
  })

  it('without a CDN, tells who delivers the files', () => {
    const counting = { cdn: false, cdnReadUntil: null }
    const p = part({ counting })
    expect(p.text()).toContain('usage.cdn.elsewhere cdn.example.test')
    expect(p.find('button').exists()).toBe(false)
    address = 'https://studio.example.test'
    expect(part({ counting }).text()).toContain('usage.cdn.none')
  })
})
