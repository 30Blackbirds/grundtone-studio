// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UsageApp } from '~~/server/lib/usage'
import { uiStubs } from '../tests/helpers/ui-stubs'
import UsageBoard from './UsageBoard.vue'

type Props = InstanceType<typeof UsageBoard>['$props']

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, v?: object) => (v ? `${key} ${Object.values(v).join('/')}` : key),
    locale: { value: 'en' },
  }))
  vi.stubGlobal('relativeTime', () => 'just now')
  vi.stubGlobal('absoluteDate', (d: Date) => d.toISOString())
})

const app = (over: Partial<UsageApp> = {}): UsageApp => ({
  id: 'k1',
  name: 'Ticket page',
  brandId: 'b1',
  keyType: 'publishable',
  environment: 'live',
  appKind: 'website',
  calls: 1500,
  refused: 12,
  rateLimit: 600,
  busiest: 600,
  limitedOn: null,
  lastUsedAt: null,
  stopped: false,
  ...over,
})
const team = {
  clients: 2,
  liveBrands: 3,
  liveBrandLimit: 10,
  keys: 4,
  people: 5,
  fontFiles: 6,
  versions: 7,
}
const usage = (over: Partial<Props['usage']> = {}): Props['usage'] => ({
  days: [
    { day: '2026-12-30', files: 150, api: 7, refused: 1, bytes: 2_000_000 },
    { day: '2026-12-31', files: 0, api: 0, refused: 0, bytes: 0 },
  ],
  before: { files: 200, api: 0, refused: 0, bytes: 0 },
  files: [{ kind: 'theme', calls: 150, bytes: 2_000_000 }],
  answeredByCdn: 0,
  apps: [],
  counting: { cdn: false, cdnReadUntil: null },
  team,
  cdnClearedAt: null,
  ...over,
})
const board = (over: Partial<Props['usage']> = {}) =>
  mount(UsageBoard, {
    props: {
      usage: usage(over),
      brands: [
        { id: 'b1', slug: 'volbeat', name: 'Volbeat', color: null } as Props['brands'][number],
      ],
      slug: 'blackhearts',
      orgId: 'org-1',
      isOwner: true,
    },
    global: {
      components: uiStubs,
      stubs: {
        DayChart: true,
        UsageCdn: { name: 'UsageCdn', props: ['answered'], template: '<i />' },
      },
    },
  })

describe('the dashboard', () => {
  it('compares with the period before', () => {
    expect(board().text()).toContain('usage.more 50/2')
    const less = board({ before: { files: 600, api: 0, refused: 0, bytes: 0 } })
    expect(less.text()).toContain('usage.less 50/2')
    const none = board({ before: { files: 0, api: 0, refused: 0, bytes: 0 } })
    expect(none.text()).not.toMatch(/usage\.(more|less)/)
  })

  it('names the app that met its limit, the brand, the limit and the day', () => {
    const b = board({ apps: [app({ limitedOn: '2026-12-17' }), app({ id: 'k2', name: 'Shop' })] })
    const alert = b.get('[data-gt=GTAlert]').text()
    expect(alert).toContain('usage.limitedApp Ticket page/Volbeat/600/Dec 17')
    expect(alert).not.toContain('Shop')
    expect(alert).toContain('usage.limitedHelp')
  })

  it('does not ask for a higher limit for a stopped key', () => {
    const b = board({ apps: [app({ limitedOn: '2026-12-17', stopped: true })] })
    expect(b.find('[data-gt=GTAlert]').exists()).toBe(false)
    expect(b.get('[data-col=app]').text()).toContain('usage.stopped')
  })

  it('lists an app with brand, kind, calls and limit, and a team key without a brand', () => {
    const b = board({
      apps: [
        app(),
        app({ id: 'k2', brandId: null, appKind: null, keyType: 'provisioning', name: null }),
      ],
    })
    const cell = (col: string) => b.findAll(`[data-col=${col}]`).map((c) => c.text())
    expect(cell('brand')).toEqual(['Volbeat', '–'])
    expect(b.get('[data-col=brand] a').attributes('href')).toBe(
      '/orgs/blackhearts/projects/volbeat/keys',
    )
    expect(cell('kind')).toEqual(['appKinds.website.label', 'audit.keyTypes.provisioning'])
    expect(cell('busiest')[0]).toBe('usage.ofLimit 600/600')
    expect(cell('app')[1]).toBe('usage.unnamed')
  })

  it('shows no table of apps to somebody who gets none, and no team for one brand', () => {
    const b = board({ team: null })
    expect(b.text()).not.toContain('usage.apps')
    expect(b.text()).not.toContain('usage.team')
    expect(board().text()).toContain('usage.ofLimit 3/10')
  })

  it('🔴 says when calls the CDN answers are missing, and until when they are counted', () => {
    expect(board().text()).not.toMatch(/studioOnly|cdnUntil/)
    expect(board({ counting: { cdn: true, cdnReadUntil: null } }).text()).toContain('studioOnly')
    const read = board({ counting: { cdn: true, cdnReadUntil: '2026-12-31T10:00:00.000Z' } })
    expect(read.text()).toContain('usage.cdnUntil 2026-12-31T10:00:00.000Z')
  })

  it('🔴 rounds the share of the CDN down, and has none without calls', () => {
    const share = (b: ReturnType<typeof board>) =>
      b.getComponent({ name: 'UsageCdn' }).props('answered')
    const day = { day: '2026-12-31', api: 0, refused: 0, bytes: 1 }
    expect(share(board({ days: [{ ...day, files: 1000 }], answeredByCdn: 999 }))).toBe(99)
    expect(share(board({ days: [{ ...day, files: 0 }] }))).toBeNull()
  })

  it('without calls it says so in place of empty charts', () => {
    const days = [{ day: '2026-12-31', files: 0, api: 0, refused: 0, bytes: 0 }]
    const b = board({ days })
    expect(b.text()).toContain('usage.quietBody')
    expect(b.findComponent({ name: 'DayChart' }).exists()).toBe(false)
    expect(b.text()).toContain('usage.team.title')
  })
})
