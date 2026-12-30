import { inkOn, parseColor, type RGB } from './contrast'

/** One bar of the tone scale. `height` is a percentage of the room it hangs in. */
export interface Tone {
  color: string
  height: number
}

// Lightness of the nine bars, light to dark. The main colour takes the place of
// the nearest one, and the bars get shorter with the distance from it.
const LIGHTNESS = [0.95, 0.87, 0.78, 0.68, 0.58, 0.48, 0.38, 0.28, 0.2]
const HEIGHTS = [100, 74, 58, 46, 37, 30, 25, 21, 18]

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

interface Lch {
  l: number
  c: number
  h: number
}

// OKLCH, because equal steps in its lightness look equal for every hue.
// Matrices: https://bottosson.github.io/posts/oklab/
function toLch({ r, g, b }: RGB): Lch {
  const [lr, lg, lb] = [r, g, b].map((v) => toLinear(v / 255))
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(a, bb),
    h: Math.atan2(bb, a),
  }
}

function toHex({ l: lightness, c, h }: Lch): string {
  // Lower the chroma until the colour exists on a screen.
  for (let chroma = c; ; chroma = Math.max(chroma - 0.004, 0)) {
    const a = chroma * Math.cos(h)
    const b = chroma * Math.sin(h)
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
    if (chroma === 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005)) {
      const hex = rgb.map((v) =>
        Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      return `#${hex.join('')}`
    }
  }
}

/** The tone scale of a brand's main colour; empty when it is not a plain hex colour. */
export function tones(color: string | null | undefined): Tone[] {
  const rgb = parseColor(color)
  if (!color || !rgb) return []
  const main = toLch(rgb)
  const distances = LIGHTNESS.map((l) => Math.abs(l - main.l))
  const at = distances.indexOf(Math.min(...distances))
  return LIGHTNESS.map((l, i) => ({
    color:
      i === at
        ? color.trim()
        : toHex({ l, c: main.c * (1 - Math.abs(l - main.l) * 0.9), h: main.h }),
    height: HEIGHTS[Math.abs(i - at)]!,
  }))
}

/** Paints a field in a brand's colour; the stylesheet has the plain one. */
export function fieldStyle(color: string | null | undefined): Record<string, string> {
  const ink = inkOn(color)
  return color && ink ? { '--field': color.trim(), '--field-ink': ink } : {}
}

/** Five made-up brands for the wall beside the sign-in form: example data, not Studio's own colours. */
export const WALL_COLORS = ['#b3261e', '#e0a100', '#00695c', '#1d5fa8', '#5b3fd0'] as const
