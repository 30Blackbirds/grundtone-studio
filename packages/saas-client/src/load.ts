import { createTheme } from '@grundtone/core'
import { applyThemeToDOM } from './applyThemeToDOM'
import { addFonts, slotFamilies, type FontSlots } from './fonts'
import { placeLogo, type Logo } from './logo'

export type Mode = 'light' | 'dark'

export interface LoadOptions {
  /** The key of your app, from Studio. */
  apiKey: string
  /** The address of your Studio, such as `https://studio.example`. */
  cdnBase: string
  /** `auto` follows the visitor's device. */
  mode: Mode | 'auto'
  /** The part of the page to theme. The whole page without it. */
  target?: HTMLElement
  /** Called with the published values when the theme is on. */
  onLoad?: (tokens: unknown, theme: Theme) => void
  /** Called when the theme, or later one of its fonts, cannot be loaded. */
  onError?: (err: unknown) => void
}

export interface Theme {
  /** The published values, as in `tokens.json`. */
  readonly tokens: unknown
  /** What shows now. */
  readonly mode: Mode
  /** The addresses of the logo. Without a dark logo, both are the same. */
  readonly logo: Logo | undefined
  /** Changes light and dark without fetching again. */
  setMode(mode: Mode | 'auto'): void
  /** Stops following the device and filling in logos. The theme stays on. */
  stop(): void
}

// Typed here and not from Studio: an app can have an older client than its Studio.
interface PublishedTokens extends Record<string, unknown> {
  colors?: Record<string, string>
  dark?: { colors?: Record<string, string> }
  typography?: { fontFamily?: Record<string, string>; slots?: FontSlots }
  assets?: { logo?: { file: string }; logoDark?: { file: string } }
}

interface OnElement {
  order: number
  remove: () => void
}

/** What each element has now, so a second load takes over from the first. */
const themed = new WeakMap<Element, OnElement>()
let calls = 0

// Not in every place tests run, such as jsdom.
const device = () => window.matchMedia?.('(prefers-color-scheme: dark)')

/** The same rule as `tokens.css`: the page's own choice, else the visitor's device. */
function automatic(): Mode {
  const chosen = document.documentElement.getAttribute('data-gt-mode')
  if (chosen === 'light' || chosen === 'dark') return chosen
  return device()?.matches ? 'dark' : 'light'
}

function bothModes({ dark, ...tokens }: PublishedTokens) {
  const typography = {
    ...tokens.typography,
    fontFamily: { ...tokens.typography?.fontFamily, ...slotFamilies(tokens.typography?.slots) },
  }
  const light = { ...tokens, typography }
  // `createTheme` is typed for whole themes, and a brand may have chosen only some values.
  return createTheme({
    light: light as never,
    dark: { ...light, colors: { ...tokens.colors, ...dark?.colors } } as never,
  })
}

export async function load(options: LoadOptions): Promise<Theme> {
  try {
    return await start(options)
  } catch (err) {
    options.onError?.(err)
    throw err
  }
}

async function start(options: LoadOptions): Promise<Theme> {
  if (!options.apiKey) {
    throw new Error('Grundtone: apiKey is required. Make a key for your app in Studio.')
  }
  if (!options.cdnBase) {
    throw new Error(
      'Grundtone: cdnBase is required. It is the address of your Studio, such as https://studio.example',
    )
  }
  if (typeof document === 'undefined') {
    throw new Error(
      'Grundtone: the theme can only be put on in a browser. On a server, link tokens.css in the head.',
    )
  }

  const order = ++calls
  const files = `${options.cdnBase.replace(/\/+$/, '')}/k/${encodeURIComponent(options.apiKey)}/`
  const res = await fetch(`${files}tokens.json`, { headers: { Accept: 'application/json' } })
  if (!res.ok) {
    throw new Error(`Grundtone: the theme was not loaded: ${res.status} ${res.statusText}`.trim())
  }
  const tokens = (await res.json()) as PublishedTokens
  const themes = bothModes(tokens)

  const root = options.target ?? document.documentElement
  const { logo: picture, logoDark = picture } = tokens.assets ?? {}
  const logo =
    picture && logoDark ? { light: files + picture.file, dark: files + logoDark.file } : undefined

  // A brand without dark colours looks the same in dark. The design system's own
  // dark colours would be mixed with the brand's light ones.
  const hasDark = Object.keys(tokens.dark?.colors ?? {}).length > 0
  let choice = options.mode
  const wanted = (): Mode => {
    if (!hasDark) return 'light'
    return choice === 'auto' ? automatic() : choice === 'dark' ? 'dark' : 'light'
  }
  let mode = wanted()
  let isOn = false
  const placer = logo && placeLogo(root, logo, (el) => themed.has(el))

  const show = () => {
    mode = wanted()
    applyThemeToDOM(themes[mode] as never, root)
    placer?.show(mode)
  }
  const update = () => {
    if (isOn && wanted() !== mode) show()
  }

  const visitor = device()
  const page = new MutationObserver(update)
  const stop = () => {
    visitor?.removeEventListener('change', update)
    page.disconnect()
    placer?.stop()
  }
  const theme: Theme = {
    tokens,
    logo,
    get mode() {
      return mode
    },
    setMode(next) {
      choice = next
      update()
    },
    stop,
  }

  // A slow answer to an earlier call must not replace a later one.
  const before = themed.get(root)
  if (before && before.order > order) return theme

  const removeFonts = addFonts(tokens.typography?.slots, files, options.onError)
  isOn = true
  before?.remove()
  themed.set(root, {
    order,
    remove() {
      isOn = false
      stop()
      removeFonts()
      placer?.restore()
    },
  })
  show()
  visitor?.addEventListener('change', update)
  page.observe(document.documentElement, { attributeFilter: ['data-gt-mode'] })
  placer?.follow()

  options.onLoad?.(tokens, theme)
  return theme
}

/** For `app.use()`. Never stops the app: an error goes to `onError`, or to the console. */
export function install(options: LoadOptions): void {
  // A server renders the same app. The theme is put on in the browser.
  if (typeof document === 'undefined') return
  load(options).catch((err) => {
    if (!options.onError) console.warn(err)
  })
}
