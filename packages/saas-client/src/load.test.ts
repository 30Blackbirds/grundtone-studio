import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadByApiKey, grundtone, VERSION, type GrundtoneOptions, type Theme } from './index'
import { version } from '../package.json'

const STUDIO = 'https://studio.example'
const KEY = { apiKey: 'pk_live_x', cdnBase: STUDIO }
const TOKENS = {
  colors: { primary: '#112233', background: '#ffffff' },
  dark: { colors: { background: '#111318' } },
}

const root = document.documentElement
const fetchMock = vi.fn()
const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, statusText: status === 200 ? 'OK' : 'Unauthorized' })
const color = (name: string, el: HTMLElement = root) => el.style.getPropertyValue(`--color-${name}`)
const settled = () => new Promise((done) => setTimeout(done, 0))

/** The visitor's device, which can change while the page is open. */
let device: { matches: boolean; change: (dark: boolean) => void; listeners: Set<() => void> }

/** happy-dom has no fonts. This one fails or comes when the test says so. */
class FakeFontFace {
  static made: FakeFontFace[] = []
  fail!: (err: unknown) => void
  loaded = new Promise((_, reject) => (this.fail = reject))
  constructor(
    readonly family: string,
    readonly source: string,
    readonly descriptors: Record<string, string>,
  ) {
    FakeFontFace.made.push(this)
  }
}
let fonts: Set<FakeFontFace>

const loaded: Theme[] = []
async function load(options: Partial<GrundtoneOptions> = {}) {
  const theme = await loadByApiKey({ ...KEY, ...options })
  loaded.push(theme)
  return theme
}

beforeEach(() => {
  root.removeAttribute('style')
  root.removeAttribute('data-gt-mode')
  document.body.innerHTML = ''
  const listeners = new Set<() => void>()
  device = {
    matches: false,
    listeners,
    change(dark) {
      device.matches = dark
      listeners.forEach((listener) => listener())
    },
  }
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === '(prefers-color-scheme: dark)' && device.matches
    },
    addEventListener: (_: string, f: () => void) => listeners.add(f),
    removeEventListener: (_: string, f: () => void) => listeners.delete(f),
  }))
  FakeFontFace.made = []
  fonts = new Set()
  vi.stubGlobal('FontFace', FakeFontFace)
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
  fetchMock.mockReset().mockImplementation(async () => answer(TOKENS))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  loaded.splice(0).forEach((theme) => theme.stop())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('loading', () => {
  it('has the version of the package', () => {
    expect(VERSION).toBe(version)
  })

  it('asks the given Studio with the key', async () => {
    await load({ cdnBase: `${STUDIO}/`, apiKey: 'pk/with space' })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${STUDIO}/k/pk%2Fwith%20space/tokens.json`,
    ])
  })

  it.each([
    ['apiKey', { apiKey: '', cdnBase: STUDIO }],
    ['cdnBase', { apiKey: 'pk_live_x' } as GrundtoneOptions],
  ])('says so when %s is missing, and asks no server', async (name, options) => {
    const onError = vi.fn()
    await expect(loadByApiKey({ ...options, onError })).rejects.toThrow(`${name} is required`)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['a refused key', async () => answer({}, 401), /401 Unauthorized/],
    ['no connection', () => Promise.reject(new TypeError('offline')), /offline/],
    ['an answer that is no theme', async () => new Response('<html>'), /./],
  ])('leaves the page as it was after %s', async (_, reply, message) => {
    fetchMock.mockImplementation(reply)
    const onError = vi.fn()
    await expect(loadByApiKey({ ...KEY, onError })).rejects.toThrow(message)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(root.getAttribute('style')).toBeNull()
  })

  it('gives the values and the theme to onLoad', async () => {
    const onLoad = vi.fn()
    const theme = await load({ onLoad })
    expect(onLoad).toHaveBeenCalledExactlyOnceWith(TOKENS, theme)
    expect(theme.tokens).toEqual(TOKENS)
  })

  it('themes one part of the page', async () => {
    const target = document.createElement('div')
    await load({ target, mode: 'dark' })
    expect(color('background', target)).toBe('#111318')
    expect(target.style.getPropertyValue('color-scheme')).toBe('dark')
    expect(color('background')).toBe('')
  })

  it('works where there are no fonts and no device to follow, as in jsdom', async () => {
    vi.stubGlobal('matchMedia', undefined)
    Object.defineProperty(document, 'fonts', { value: undefined, configurable: true })
    const body = { source: 'curated', family: 'Inter', weights: [400], fallbacks: ['humanist'] }
    fetchMock.mockImplementation(async () => answer({ ...TOKENS, typography: { slots: { body } } }))
    expect((await load()).mode).toBe('light')
    expect(root.style.getPropertyValue('--font-family-base')).toContain('Inter')
  })

  it('says that a server cannot put it on', async () => {
    vi.stubGlobal('document', undefined)
    await expect(loadByApiKey(KEY)).rejects.toThrow(/tokens\.css/)
  })
})

describe('light and dark', () => {
  it('follows the device, also while the page is open', async () => {
    const theme = await load()
    expect([theme.mode, color('background')]).toEqual(['light', '#ffffff'])
    device.change(true)
    expect([theme.mode, color('background')]).toEqual(['dark', '#111318'])
    device.change(false)
    expect([theme.mode, color('background')]).toEqual(['light', '#ffffff'])
  })

  it.each(['light', 'dark'] as const)('%s stays when the device changes', async (mode) => {
    const theme = await load({ mode })
    device.change(mode === 'light')
    expect(theme.mode).toBe(mode)
  })

  it("follows the page's own choice before the device, as tokens.css does", async () => {
    root.setAttribute('data-gt-mode', 'dark')
    const theme = await load()
    expect(theme.mode).toBe('dark')
    root.setAttribute('data-gt-mode', 'light')
    device.change(true)
    await settled()
    expect(theme.mode).toBe('light')
    root.removeAttribute('data-gt-mode')
    await settled()
    expect(theme.mode).toBe('dark')
  })

  it('can be changed by the app without fetching again', async () => {
    const theme = await load({ mode: 'light' })
    theme.setMode('dark')
    expect([theme.mode, color('background')]).toEqual(['dark', '#111318'])
    theme.setMode('auto')
    expect(theme.mode).toBe('light')
    device.change(true)
    expect(theme.mode).toBe('dark')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('looks the same in dark without dark colours', async () => {
    fetchMock.mockImplementation(async () => answer({ colors: TOKENS.colors }))
    await load({ mode: 'light' })
    const light = root.getAttribute('style')
    for (const mode of ['dark', 'auto'] as const) {
      root.removeAttribute('style')
      device.change(true)
      expect((await load({ mode })).mode).toBe('light')
      // Every value, also those the brand has not chosen, and the colour scheme.
      expect(root.getAttribute('style')).toBe(light)
    }
  })

  it('stops following', async () => {
    const theme = await load()
    theme.stop()
    device.change(true)
    expect(theme.mode).toBe('light')
    expect(device.listeners.size).toBe(0)
  })
})

describe('loading twice', () => {
  const heading = {
    source: 'curated',
    family: 'Inter',
    weights: [700],
    fallbacks: ['system-grotesk'],
  }

  it('the second theme takes over, with nothing left of the first', async () => {
    fetchMock.mockImplementationOnce(async () =>
      answer({ ...TOKENS, typography: { slots: { heading } } }),
    )
    const first = await load()
    expect(root.style.getPropertyValue('--font-family-heading')).toContain('Inter')
    expect(fonts.size).toBe(1)

    await load({ apiKey: 'pk_live_other', mode: 'light' })
    expect(root.style.getPropertyValue('--font-family-heading')).not.toContain('Inter')
    expect(fonts.size).toBe(0)
    first.setMode('dark')
    device.change(true)
    expect(color('background')).toBe('#ffffff')
  })

  it('a slow answer to the first call does not replace the second', async () => {
    let reply!: (res: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise((done) => (reply = done)))
    const onLoad = vi.fn()
    const first = load({ onLoad })
    await load({ apiKey: 'pk_live_other' })
    reply(answer({ colors: { primary: '#ff0000' } }))
    ;(await first).setMode('dark')
    expect(color('primary')).toBe('#112233')
    expect(onLoad).not.toHaveBeenCalled()
  })
})

describe('fonts', () => {
  const slots = {
    heading: {
      source: 'custom',
      family: "Rock 'n' Roll",
      weights: [700],
      fallbacks: ['serif-classic'],
      files: { '700': 'fonts/heading-rock-abc.woff2' },
    },
    body: {
      source: 'curated',
      family: 'Source Sans 3',
      weights: [400, 600],
      fallbacks: ['system-grotesk'],
    },
  }
  beforeEach(() => {
    fetchMock.mockImplementation(async () =>
      answer({ typography: { fontFamily: { base: 'Old', mono: 'Courier' }, slots } }),
    )
  })

  it('adds each file, and shows text while it comes', async () => {
    await load()
    const files = `${STUDIO}/k/pk_live_x/fonts`
    expect([...fonts].map((f) => [f.family, f.source, f.descriptors])).toEqual([
      ['Rock n Roll', `url("${files}/heading-rock-abc.woff2")`, { weight: '700', display: 'swap' }],
      [
        'Source Sans 3',
        `url("${files}/body-source-sans-3-400.woff2")`,
        { weight: '400', display: 'swap' },
      ],
      [
        'Source Sans 3',
        `url("${files}/body-source-sans-3-600.woff2")`,
        { weight: '600', display: 'swap' },
      ],
    ])
  })

  it('uses a chosen font before a written one', async () => {
    await load()
    const family = (name: string) => root.style.getPropertyValue(`--font-family-${name}`)
    expect(family('base')).toBe("'Source Sans 3', 'Segoe UI', Roboto, sans-serif")
    expect(family('heading')).toBe("'Rock n Roll', Georgia, Cambria, serif")
    expect(family('mono')).toBe('Courier')
  })

  it('tells the app when one cannot be loaded, and keeps the theme', async () => {
    const onError = vi.fn()
    await load({ onError })
    FakeFontFace.made[1]!.fail(new Error('403'))
    await settled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]![0].message).toContain('Source Sans 3 400')
  })

  it('needs no handler', async () => {
    await load()
    FakeFontFace.made[0]!.fail(new Error('403'))
    await settled()
  })
})

describe('logo', () => {
  const files = `${STUDIO}/k/pk_live_x/`
  const assets = { logo: { file: 'logo-a.svg' }, logoDark: { file: 'logo-dark-b.svg' } }
  const marked = (id: string) => `<img id="${id}" data-gt-logo alt="Our shop" src="/before.svg">`
  const src = (id: string) => document.getElementById(id)!.getAttribute('src')
  beforeEach(() => {
    fetchMock.mockImplementation(async () => answer({ ...TOKENS, assets }))
  })

  it('fills a marked picture, keeps its text, and leaves others alone', async () => {
    document.body.innerHTML = `${marked('a')}<img id="b" src="/other.png">`
    const theme = await load({ mode: 'light' })
    expect(src('a')).toBe(`${files}logo-a.svg`)
    expect(document.getElementById('a')!.getAttribute('alt')).toBe('Our shop')
    expect(src('b')).toBe('/other.png')
    expect(theme.logo).toEqual({
      light: `${files}logo-a.svg`,
      dark: `${files}logo-dark-b.svg`,
    })
    theme.setMode('dark')
    expect(src('a')).toBe(`${files}logo-dark-b.svg`)
  })

  it('fills a picture that the app adds later', async () => {
    await load({ mode: 'dark' })
    document.body.innerHTML = `<main>${marked('late')}</main>`
    await settled()
    expect(src('late')).toBe(`${files}logo-dark-b.svg`)
  })

  it('uses the logo in dark when there is no dark one', async () => {
    fetchMock.mockImplementation(async () => answer({ ...TOKENS, assets: { logo: assets.logo } }))
    expect((await load()).logo?.dark).toBe(`${files}logo-a.svg`)
  })

  it('leaves a marked picture as it was for a brand without a logo', async () => {
    fetchMock.mockImplementation(async () => answer(TOKENS))
    document.body.innerHTML = marked('a')
    expect((await load()).logo).toBeUndefined()
    expect(src('a')).toBe('/before.svg')
  })

  it('gives pictures back what they had when a brand without a logo takes over', async () => {
    document.body.innerHTML = `${marked('a')}<img id="b" data-gt-logo alt="Our shop">`
    const theme = await load()
    theme.setMode('dark')
    fetchMock.mockImplementation(async () => answer(TOKENS))
    await load()
    expect([src('a'), src('b')]).toEqual(['/before.svg', null])
  })

  it('a part with its own theme keeps its own logo', async () => {
    document.body.innerHTML = `<section>${marked('part')}</section>${marked('page')}`
    const target = document.querySelector('section')!
    await load({ apiKey: 'pk_live_part', target, mode: 'light' })
    await load({ mode: 'light' })
    expect(src('part')).toBe(`${STUDIO}/k/pk_live_part/logo-a.svg`)
    expect(src('page')).toBe(`${files}logo-a.svg`)
  })
})

describe('the plugin for Vue', () => {
  it('puts the theme on without holding the app back', async () => {
    const onLoad = vi.fn((_: unknown, theme: Theme) => void loaded.push(theme))
    grundtone.install({}, { ...KEY, onLoad })
    expect(color('primary')).toBe('')
    await vi.waitFor(() => expect(onLoad).toHaveBeenCalled())
    expect(color('primary')).toBe('#112233')
  })

  it('gives an error to the handler once, or else to the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onError = vi.fn()
    grundtone.install({}, { apiKey: '', cdnBase: STUDIO, onError })
    await settled()
    expect([onError.mock.calls.length, warn.mock.calls.length]).toEqual([1, 0])
    grundtone.install({}, { apiKey: '', cdnBase: STUDIO })
    await settled()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('does nothing on a server', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('document', undefined)
    grundtone.install({}, KEY)
    await settled()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })
})
