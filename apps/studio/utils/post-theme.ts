import type { Seeds } from '@grundtone-studio/palette'
import type { FontSlot, Tokens } from '~~/server/lib/tokens'
import { toHex } from './css-values'
import type { PostFont } from './post-layout'
import { previewFontFamily, previewTheme } from './preview-theme'

export const POST_GROUNDS = ['main', 'second', 'light', 'dark'] as const
export type PostGround = (typeof POST_GROUNDS)[number]

export interface PostTheme {
  /** As #rrggbb. A brand without a second colour has no `second`. */
  grounds: Record<Exclude<PostGround, 'second'>, string> & { second?: string }
  fonts: Record<PostFont, { family: string; weight: number }>
  /** Corners of a button, in parts of its letter size. */
  corner: number
}

/** A colour that is a word or another form the browser knows. */
function askBrowser(value: string): string | null {
  const c = document.createElement('canvas').getContext('2d')
  if (!c) return null
  // An unknown colour is ignored, so what was there before stays.
  const [a, b] = ['#000000', '#ffffff'].map((before) => {
    c.fillStyle = before
    c.fillStyle = value
    return c.fillStyle
  })
  return a === b ? toHex(a!) : null
}
const hex = (value: string) => toHex(value) ?? askBrowser(value)

function corner(radius: string): number {
  const n = Number.parseFloat(radius)
  if (!Number.isFinite(n)) return 0
  return /r?em$/.test(radius) ? n : n / 16
}

/** The bold one a brand has, or a browser would draw a false one. */
function weightOf(slot: FontSlot | undefined, bold: boolean): number {
  const wanted = bold ? 700 : 400
  if (!slot) return wanted
  const distance = (w: number) => Math.abs(w - wanted)
  return [...slot.weights].sort((a, b) => distance(a) - distance(b))[0]!
}

/** The theme takes any text as a font. A canvas ignores one it cannot read. */
function readable(family: string): string {
  const c = document.createElement('canvas').getContext('2d')
  if (!c) return family
  c.font = '10px serif'
  c.font = `20px ${family}`
  return c.font.startsWith('20px') ? family : 'sans-serif'
}

export function postTheme(tokens: Tokens, seeds: Seeds | null): PostTheme {
  const light = previewTheme(tokens, 'base')
  const { colors: dark } = previewTheme(tokens, 'dark')
  const main = seeds?.primary ?? light.colors.primary
  const second = seeds ? seeds.secondary : tokens.colors?.secondary
  const slots = tokens.typography?.slots
  const family = (role: 'heading' | 'body') => {
    const slot = slots?.[role]
    const plain = light.typography.fontFamily[role === 'body' ? 'base' : role]
    return slot ? previewFontFamily(slot, role) : readable(plain)
  }
  const secondHex = second && hex(second)
  return {
    grounds: {
      main: hex(main) ?? '#000000',
      ...(secondHex && { second: secondHex }),
      light: hex(light.colors.background) ?? '#ffffff',
      dark: hex(dark.background) ?? '#000000',
    },
    fonts: {
      heading: { family: family('heading'), weight: weightOf(slots?.heading, true) },
      line: { family: family('body'), weight: weightOf(slots?.body, false) },
      button: { family: family('body'), weight: weightOf(slots?.body, true) },
    },
    corner: corner(light.radius.md),
  }
}
