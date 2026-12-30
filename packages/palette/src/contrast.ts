// WCAG 2.1 contrast helpers.
//
// Token editor uses these to show a pass/fail badge next to color pairs that
// matter for accessibility (text-on-background, button-text-on-button, etc.).
// Pure functions, no DOM access — safe to call from any Vue component or test.
//
// References:
//   - https://www.w3.org/TR/WCAG21/#contrast-minimum  (AA: 4.5 normal / 3 large)
//   - https://www.w3.org/TR/WCAG21/#contrast-enhanced (AAA: 7 normal / 4.5 large)

export interface RGB {
  r: number // 0–255
  g: number
  b: number
}

// As good as black, and it has to be: with a lighter one, the better of the two
// drops below 4.5 on middle greys.
const DARK_INK = '#050409'
const LIGHT_INK = '#ffffff'

export type WcagLevel = 'AAA' | 'AA' | 'AA-large' | 'fail'

const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/**
 * Parse a CSS color string into RGB. Handles opaque hex (3 or 6 digit) only
 * — the editor's <input type="color"> only emits 6-digit hex, so this covers
 * the realistic input. Returns null for:
 *   - unparseable values (rgb(), hsl(), named, var(--token))
 *   - 8-digit hex with alpha — contrast against semi-transparent colors
 *     depends on what's underneath, which we can't know here. Treating an
 *     #RRGGBBAA as its opaque RGB silently produces wrong ratios, so we
 *     surface a neutral "—" badge instead.
 */
export function parseColor(input: string | undefined | null): RGB | null {
  if (!input) return null
  const v = input.trim()
  let hex = HEX_RE.exec(v)?.[1]
  if (!hex) return null
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((c) => c + c)
      .join('')
  }
  const n = parseInt(hex, 16)
  return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff }
}

/** One sRGB channel, 0 to 255, as light. */
export function toLinear(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/**
 * Relative luminance per WCAG 2.1: converts sRGB to linear-light, then
 * applies the standard weighted sum. Output range 0 (black) – 1 (white).
 */
export function relativeLuminance({ r, g, b }: RGB): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

/**
 * Contrast ratio per WCAG 2.1 — (L1 + 0.05) / (L2 + 0.05) where L1 is the
 * lighter colour. Range: 1 (no contrast, same colour) – 21 (#000 vs #FFF).
 */
export function contrastRatio(a: RGB, b: RGB): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

export interface WcagOptions {
  // 'normal' targets 4.5 / 7 thresholds; 'large' targets 3 / 4.5 (≥ 18pt or
  // ≥ 14pt bold). UI components and graphical objects also use 3:1 (WCAG 1.4.11).
  size?: 'normal' | 'large'
}

/**
 * Bucket a contrast ratio into a WCAG level. Thresholds depend on `size`:
 *
 *   size = 'normal' (default):
 *     - 'AAA'      — ratio ≥ 7  (enhanced, comfortable for body copy)
 *     - 'AA'       — ratio ≥ 4.5 (legal minimum for normal text)
 *     - 'AA-large' — ratio ≥ 3  (passes only the large-text / UI threshold)
 *     - 'fail'     — ratio < 3
 *
 *   size = 'large' (≥ 18pt or ≥ 14pt bold, plus UI components per 1.4.11):
 *     - 'AAA'      — ratio ≥ 4.5 (enhanced large-text threshold)
 *     - 'AA'       — ratio ≥ 3  (legal minimum for large text)
 *     - 'AA-large' — never returned in large mode
 *     - 'fail'     — ratio < 3
 *
 * Use 'normal' for body, captions, labels; 'large' for headings and
 * non-text UI components.
 */
export function wcagLevel(ratio: number, opts: WcagOptions = {}): WcagLevel {
  const size = opts.size ?? 'normal'
  if (size === 'large') {
    if (ratio >= 4.5) return 'AAA'
    if (ratio >= 3) return 'AA'
    return 'fail'
  }
  if (ratio >= 7) return 'AAA'
  if (ratio >= 4.5) return 'AA'
  if (ratio >= 3) return 'AA-large'
  return 'fail'
}

/** The text colour that reads best on a colour; null when it cannot be read as hex. */
export function inkOn(color: string | undefined | null): string | null {
  const bg = parseColor(color)
  if (!bg) return null
  const ratio = (ink: string) => contrastRatio(parseColor(ink)!, bg)
  return ratio(LIGHT_INK) >= ratio(DARK_INK) ? LIGHT_INK : DARK_INK
}

/**
 * Convenience wrapper: parse two CSS color strings, compute their contrast
 * ratio, and bucket it. Returns null if either color can't be parsed.
 */
export function evaluatePair(
  fg: string | undefined | null,
  bg: string | undefined | null,
  opts: WcagOptions = {},
): { ratio: number; level: WcagLevel } | null {
  const a = parseColor(fg)
  const b = parseColor(bg)
  if (!a || !b) return null
  const ratio = contrastRatio(a, b)
  return { ratio, level: wcagLevel(ratio, opts) }
}
