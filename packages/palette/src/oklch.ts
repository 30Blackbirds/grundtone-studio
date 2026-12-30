import { toLinear, type RGB } from './contrast'

// OKLCH, because equal steps in its lightness look equal for every hue.
// Matrices: https://bottosson.github.io/posts/oklab/

export interface Lch {
  /** Lightness, 0 to 1. */
  l: number
  /** Strength of the colour; 0 is grey. */
  c: number
  /** Hue in radians. */
  h: number
}

const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

export function toLch({ r, g, b }: RGB): Lch {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)]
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

export function fromLch({ l: wanted, c, h }: Lch): string {
  const lightness = Math.min(1, Math.max(0, wanted))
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
