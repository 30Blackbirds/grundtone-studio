import { contrastRatio, parseColor, type RGB } from './contrast'
import { fromLch, toLch } from './oklch'

/** The colours a person chooses. Hex, with 3 or 6 digits. */
export interface Seeds {
  primary: string
  secondary?: string
  /** Gives page, text and lines their tone. Without it they get a little of the main colour. */
  neutral?: string
}

// The same values as @grundtone/core has. See the README for why they are copied.
const STATUS = {
  light: {
    success: '#198754',
    successLight: '#d1e7dd',
    successDark: '#146c43',
    warning: '#ffc107',
    warningLight: '#fff3cd',
    warningDark: '#cc9a06',
    error: '#c92a3a',
    errorLight: '#f8d7da',
    errorDark: '#b02a37',
    info: '#0dcaf0',
    infoLight: '#cff4fc',
    infoDark: '#0aa2c0',
  },
  dark: {
    success: '#51cf66',
    successLight: '#1a3d20',
    successDark: '#40c057',
    warning: '#ffd43b',
    warningLight: '#3d3a1a',
    warningDark: '#fab005',
    error: '#ff6b6b',
    errorLight: '#3d1a1c',
    errorDark: '#fa5252',
    info: '#4dabf7',
    infoLight: '#1a2e3d',
    infoDark: '#339af0',
  },
}

export interface Pair {
  fg: string
  bg: string
  /** The least contrast that passes: 4.5 for text, 3 for lines and focus. */
  needs: 4.5 | 3
}

const on = (fg: string, needs: 4.5 | 3, ...bgs: string[]): Pair[] =>
  bgs.map((bg) => ({ fg, bg, needs }))

/** What a generated theme promises. */
export const PAIRS: readonly Pair[] = [
  ...on('text', 4.5, 'background', 'backgroundAlt', 'surface', 'surfaceAlt', 'surfaceRaised'),
  ...on('text', 4.5, 'secondary', 'secondaryLight', 'secondaryDark', 'desk'),
  ...on('text', 4.5, 'successLight', 'warningLight', 'errorLight', 'infoLight'),
  ...on('textSecondary', 4.5, 'background', 'surface', 'surfaceRaised'),
  ...on('textTertiary', 4.5, 'background'),
  ...on('textPlaceholder', 4.5, 'background'),
  ...on('textInverse', 4.5, 'text'),
  ...on('primary', 4.5, 'background', 'surface', 'surfaceRaised'),
  ...on('onPrimary', 4.5, 'primary', 'primaryLight', 'primaryDark'),
  ...on('error', 4.5, 'background', 'surfaceRaised'),
  ...on('borderMedium', 3, 'background', 'surface'),
  ...on('focus', 3, 'background', 'surface'),
]

type Colors = Record<string, string>

const passes = (colors: Colors, { fg, bg, needs }: Pair) => {
  const [a, b] = [parseColor(colors[fg]), parseColor(colors[bg])]
  // A colour with transparency cannot be calculated, and no change here would help it.
  return !a || !b || contrastRatio(a, b) >= needs
}

/**
 * The colour nearest in lightness to the one in `slot` that passes `pairs`. The
 * colour itself when it passes; null when no lightness does.
 */
export function nearestPassing(
  colors: Colors,
  slot: string,
  pairs: readonly Pair[] = PAIRS.filter((p) => p.fg === slot || p.bg === slot),
): string | null {
  const rgb = parseColor(colors[slot])
  if (!rgb) return null
  const ok = (value: string) => pairs.every((p) => passes({ ...colors, [slot]: value }, p))
  if (ok(colors[slot]!)) return colors[slot]!
  const from = toLch(rgb)
  for (let step = 0.005; step <= 1; step += 0.005) {
    for (const l of [from.l - step, from.l + step]) {
      if (l < 0 || l > 1) continue
      const candidate = fromLch({ ...from, l })
      if (ok(candidate)) return candidate
    }
  }
  return null
}

function read(name: string, value: string): RGB {
  const rgb = parseColor(value)
  if (!rgb) throw new TypeError(`${name} must be a hex colour with 3 or 6 digits`)
  return rgb
}

const hex = ({ r, g, b }: RGB) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
const alpha = (color: string, a: number) => {
  const { r, g, b } = parseColor(color)!
  return `rgba(${r},${g},${b},${a})`
}

/**
 * Every colour of a theme. The same seeds always give the same theme. The main
 * colour is moved only when it cannot be read: compare `primary` with the seed.
 */
export function generate(seeds: Seeds, mode: 'light' | 'dark') {
  const dark = mode === 'dark'
  const brand = read('primary', seeds.primary)
  const main = toLch(brand)
  const second = seeds.secondary ? toLch(read('secondary', seeds.secondary)) : null
  const greys = seeds.neutral ? toLch(read('neutral', seeds.neutral)) : main
  const tint = Math.min(greys.c, seeds.neutral ? 0.03 : 0.012)
  const grey = (l: number, strength = 1) => fromLch({ l, c: tint * strength, h: greys.h })

  const base = dark
    ? {
        background: grey(0.17),
        backgroundAlt: grey(0.2),
        surface: grey(0.22),
        surfaceAlt: grey(0.26),
        surfaceRaised: grey(0.245),
        modalBackdrop: 'rgba(0,0,0,0.7)',
        text: grey(0.95),
        textSecondary: grey(0.79),
        textTertiary: grey(0.72),
        textInverse: grey(0.17),
        textPlaceholder: grey(0.71),
        textDisabled: grey(0.45),
        borderLight: grey(0.33),
        borderMedium: grey(0.57),
        borderStrong: grey(0.66),
        borderInverse: 'rgba(0,0,0,0.3)',
        desk: grey(0.19),
        deskDot: grey(0.29),
        titlebarStripe: grey(0.35),
      }
    : {
        background: '#ffffff',
        backgroundAlt: grey(0.985, 0.5),
        surface: grey(0.975),
        surfaceAlt: grey(0.955),
        surfaceRaised: '#ffffff',
        modalBackdrop: 'rgba(0,0,0,0.5)',
        text: grey(0.26, 2),
        textSecondary: grey(0.47, 2),
        textTertiary: grey(0.53),
        textInverse: '#ffffff',
        textPlaceholder: grey(0.53),
        textDisabled: grey(0.83),
        borderLight: grey(0.91),
        borderMedium: grey(0.63),
        borderStrong: grey(0.53),
        borderInverse: 'rgba(255,255,255,0.2)',
        desk: grey(0.935),
        deskDot: grey(0.86),
        titlebarStripe: grey(0.9),
      }

  // Text stands on it, so it is a pale tone of the second colour and not the colour itself.
  const pale = (l: number) =>
    fromLch(
      second ? { l, c: Math.min(second.c, 0.07), h: second.h } : { l, c: tint * 2, h: greys.h },
    )
  const [secondary, secondaryLight, secondaryDark] = (
    dark ? [0.32, 0.38, 0.28] : [0.92, 0.96, 0.87]
  ).map(pale) as [string, string, string]

  // A dark main colour would disappear on a dark page.
  const wanted = dark && main.l < 0.72 ? fromLch({ ...main, l: 0.72 }) : hex(brand)
  const primary =
    nearestPassing(
      { ...base, primary: wanted },
      'primary',
      PAIRS.filter((p) => p.fg === 'primary'),
    ) ?? wanted
  const used = toLch(parseColor(primary)!)
  const onPrimary = dark ? grey(0.17) : '#ffffff'
  const tone = (name: 'primaryLight' | 'primaryDark', l: number) =>
    nearestPassing({ onPrimary, [name]: fromLch({ ...used, l }) }, name) ?? primary

  return {
    ...base,
    ...STATUS[mode],
    primary,
    primaryLight: tone('primaryLight', used.l + 0.08),
    // Buttons use it under the pointer. Nothing is darker than black, so there it is lighter.
    primaryDark: tone('primaryDark', used.l < 0.16 ? 0.3 : used.l - 0.08),
    onPrimary,
    secondary,
    secondaryLight,
    secondaryDark,
    surfaceOverlay: alpha(base.surface, 0.95),
    neutral: base.textSecondary,
    focus: primary,
    focusRing: alpha(primary, 0.7),
  }
}

export type Palette = ReturnType<typeof generate>
