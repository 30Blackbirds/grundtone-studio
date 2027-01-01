import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { version } from '../package.json'
import { loadByApiKey } from './index'
import type * as Hosted from './hosted'

// Runs the committed file that Studio serves, not the source: the package and the
// file of the same version must do the same. `scripts/boot-smoke.sh` checks that
// the committed file is what the build makes, so after a change run
// `pnpm build && pnpm contract` before these.
const served = import.meta.glob<string>('../../../apps/studio/sdk-contract/*.js', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const file = served[`../../../apps/studio/sdk-contract/v${version}.js`]!

const TOKENS = {
  colors: { primary: '#112233' },
  dark: { colors: { primary: '#445566' } },
  radius: { md: '9px' },
  typography: {
    slots: {
      body: { source: 'curated', family: 'Inter', weights: [400], fallbacks: ['humanist'] },
    },
  },
  assets: { logo: { file: 'logo-a.svg' } },
}
const root = document.documentElement
const fetchMock = vi.fn()
const asked = () => fetchMock.mock.calls.map(([url]) => url)

/** Runs the file as a script tag with this address would. */
function run(src: string, data: Record<string, string> = {}) {
  const script = document.createElement('script')
  Object.assign(script.dataset, data)
  Object.defineProperty(script, 'src', { value: src })
  Object.defineProperty(document, 'currentScript', { value: script, configurable: true })
  const page: { GrundtoneSaasClient?: typeof Hosted } = {}
  new Function('globalThis', 'exports', 'define', file).call(page, page, undefined, undefined)
  Object.defineProperty(document, 'currentScript', { value: null, configurable: true })
  return page.GrundtoneSaasClient!
}

beforeEach(() => {
  root.removeAttribute('style')
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal(
    'FontFace',
    class {
      loaded = new Promise(() => {})
    },
  )
  Object.defineProperty(document, 'fonts', { value: new Set(), configurable: true })
  fetchMock.mockReset().mockImplementation(async () => new Response(JSON.stringify(TOKENS)))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const primary = () => root.style.getPropertyValue('--color-primary')

describe('the file Studio serves', () => {
  it.each([
    ['https://studio.example/client/v1.js', 'https://studio.example'],
    ['https://cdn.example/studio/client/v1.1.0.js?x=/client/y', 'https://cdn.example/studio'],
  ])('%s asks the Studio it came from', async (src, studio) => {
    run(src, { apiKey: 'pk_live_x' })
    expect(asked()).toEqual([`${studio}/k/pk_live_x/tokens.json`])
    await vi.waitFor(() => expect(primary()).toBe('#112233'))
  })

  it('takes another address and another mode from the tag', async () => {
    run('https://elsewhere.example/app.js', {
      apiKey: 'pk_live_x',
      cdnBase: 'https://studio.example',
      mode: 'auto',
    })
    expect(asked()).toEqual(['https://studio.example/k/pk_live_x/tokens.json'])
    await vi.waitFor(() => expect(primary()).toBe('#445566'))
  })

  it('a copy on another server asks for the address and does not guess', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    run('https://shop.example/js/v1.js', { apiKey: 'pk_live_x' })
    await vi.waitFor(() => expect(warn).toHaveBeenCalled())
    expect(String(warn.mock.calls[0]![0])).toContain('cdnBase is required')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does nothing by itself without a key', () => {
    run('https://studio.example/client/v1.js')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('runs in a page that does not say it is UTF-8', () => {
    // A script without a charset is read as the page is, and one character that
    // is not ASCII in a pattern stopped the whole file.
    expect(file).toMatch(/^[\0-\x7f]*$/)
  })

  it('has the version of the package', () => {
    expect(run('https://studio.example/client/v1.js').VERSION).toBe(version)
  })

  it.each(['light', 'dark', 'auto'] as const)(
    '%s looks as it does with the package',
    async (mode) => {
      const options = { apiKey: 'pk_live_x', mode, cdnBase: 'https://studio.example' }
      const hosted = await run('https://studio.example/client/v1.js').loadByApiKey(options)
      const style = root.getAttribute('style')
      root.removeAttribute('style')
      const own = await loadByApiKey(options)
      expect(style).toBe(root.getAttribute('style'))
      expect(style).toContain('Inter')
      expect({ ...hosted, mode: hosted.mode }).toMatchObject({
        tokens: own.tokens,
        logo: own.logo,
        mode: own.mode,
      })
      own.stop()
      hosted.stop()
    },
  )
})
