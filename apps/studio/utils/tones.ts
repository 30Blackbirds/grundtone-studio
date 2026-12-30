import { fromLch, inkOn, parseColor, toLch } from '@grundtone-studio/palette'

/** One bar of the tone scale. `height` is a percentage of the room it hangs in. */
export interface Tone {
  color: string
  height: number
}

// Lightness of the nine bars, light to dark. The main colour takes the place of
// the nearest one, and the bars get shorter with the distance from it.
const LIGHTNESS = [0.95, 0.87, 0.78, 0.68, 0.58, 0.48, 0.38, 0.28, 0.2]
const HEIGHTS = [100, 74, 58, 46, 37, 30, 25, 21, 18]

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
        : fromLch({ l, c: main.c * (1 - Math.abs(l - main.l) * 0.9), h: main.h }),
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
