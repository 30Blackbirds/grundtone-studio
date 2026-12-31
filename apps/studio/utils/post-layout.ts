import type { PostSize } from './post-sizes'

// Where everything goes in a post. It draws nothing, so it can be tested without a
// browser: how wide a text is comes from outside.

export const POST_TEMPLATES = ['plain', 'tones', 'picture'] as const
export type PostTemplate = (typeof POST_TEMPLATES)[number]
export type PostFont = 'heading' | 'line' | 'button'

export interface PostText {
  heading: string
  line: string
  button: string
}
export interface Area {
  x: number
  y: number
  w: number
  h: number
}
export interface TextBlock {
  lines: string[]
  size: number
  x: number
  /** The top of the first line. */
  y: number
  lineHeight: number
}
export interface PostLayout {
  /** Where the tones or the picture go; null in the plain template. */
  art: Area | null
  /** The tones stand on the bottom edge and do not hang from the top. */
  artStands: boolean
  logo: Area | null
  button: (Area & { size: number }) | null
  heading: TextBlock
  line: TextBlock
  /** False when the text cannot be read at this size. */
  fits: boolean
}

export interface LayoutInput {
  size: PostSize
  template: PostTemplate
  text: PostText
  /** Width over height; null without a logo. */
  logoRatio: number | null
  measure: (text: string, size: number, font: PostFont) => number
}

/** A longer text fits nowhere, and measuring it would only make the page slow. */
export const POST_TEXT_MAX = 400

const BUTTON_HEIGHT = 2.1
const BUTTON_SIDE = 0.8

export function wrap(text: string, width: number, measure: (text: string) => number): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = []
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const last = lines.at(-1)
      const longer = `${last} ${word}`
      if (last !== undefined && measure(longer) <= width) lines[lines.length - 1] = longer
      else lines.push(word)
    }
    return lines
  })
}

type Shape = 'strip' | 'wide' | 'tall'

function artOf({ w, h, covered }: PostSize, shape: Shape): Area {
  // Under the profile picture, and in the part of a story the app covers: there it
  // takes no room from the text.
  if (covered?.left && shape !== 'tall') return { x: 0, y: 0, w: w * 0.4, h }
  if (covered && shape === 'tall') {
    const y = h * (1 - covered.bottom)
    return { x: 0, y, w, h: h - y }
  }
  if (shape === 'strip') return { x: w * 0.7, y: 0, w: w * 0.3, h }
  if (shape === 'wide') return { x: w * 0.57, y: 0, w: w * 0.43, h }
  return { x: 0, y: 0, w, h: h * 0.44 }
}

export function layoutPost({ size, template, text, logoRatio, measure }: LayoutInput): PostLayout {
  const { w, h, covered, least } = size
  const ratio = w / h
  const shape: Shape = ratio > 3.2 ? 'strip' : ratio > 1 ? 'wide' : 'tall'
  const small = Math.min(w, h)
  const pad = Math.round(shape === 'strip' ? h * 0.16 : small * 0.075)

  let left = Math.max(pad, (covered?.left ?? 0) * w)
  let right = w - Math.max(pad, (covered?.right ?? 0) * w)
  let top = Math.max(pad, (covered?.top ?? 0) * h)
  let bottom = h - Math.max(pad, (covered?.bottom ?? 0) * h)

  const art = template === 'plain' ? null : artOf(size, shape)
  const artStands = art !== null && art.y > 0
  if (art) {
    if (art.x > 0) right = art.x - pad
    else if (art.w < w) left = Math.max(left, art.w + pad)
    else if (artStands) bottom = Math.min(bottom, art.y - pad)
    else top = art.h + pad
  }

  const mark = Math.round(
    shape === 'strip' ? Math.min(h * 0.5, w * 0.09) : small * (shape === 'wide' ? 0.14 : 0.12),
  )
  const logoIn = (room: number) => {
    if (logoRatio === null) return null
    const width = Math.min(logoRatio * mark, room)
    return { w: width, h: width / logoRatio }
  }

  // A profile cover cannot be pressed.
  const hasButton = text.button.trim() !== '' && !(covered && shape !== 'tall')
  const buttonSize = Math.max(
    least.line,
    shape === 'strip' ? Math.min(h * 0.13, w * 0.02) : small * 0.04,
  )
  const buttonBox = hasButton
    ? {
        w: measure(text.button, buttonSize, 'button') + buttonSize * BUTTON_SIDE * 2,
        h: buttonSize * BUTTON_HEIGHT,
      }
    : null
  let logo: Area | null = null
  let button: PostLayout['button'] = null

  if (shape === 'strip') {
    const box = logoIn((right - left) * 0.3)
    if (box) {
      logo = { ...box, x: left, y: (h - box.h) / 2 }
      left += box.w + pad
    }
    if (buttonBox) {
      button = { ...buttonBox, x: right - buttonBox.w, y: (h - buttonBox.h) / 2, size: buttonSize }
      right = button.x - pad
    }
  } else {
    const box = logoIn((right - left) * 0.5)
    // With a picture on top, the logo goes to the bottom, beside the button.
    const below = art !== null && art.w === w && !artStands
    if (box && !below) {
      logo = { ...box, x: left, y: top }
      top += box.h + pad * 0.6
    }
    if (buttonBox) {
      button = { ...buttonBox, x: left, y: bottom - buttonBox.h, size: buttonSize }
    }
    if (box && below) {
      const beside = !button || button.w + pad + box.w <= right - left
      if (beside) {
        const row = Math.max(box.h, button?.h ?? 0)
        if (button) button.y = bottom - (row + button.h) / 2
        logo = { ...box, x: button ? right - box.w : left, y: bottom - (row + box.h) / 2 }
      } else {
        logo = { ...box, x: left, y: button!.y - pad * 0.6 - box.h }
      }
    }
    const lowest = [button, below ? logo : null].flatMap((a) => (a ? [a.y] : []))
    if (lowest.length) bottom = Math.min(...lowest) - pad * 0.6
  }

  const width = right - left
  const height = bottom - top
  const cut = (value: string) => value.slice(0, POST_TEXT_MAX)
  const at = (px: number) => {
    const linePx = Math.max(least.line, px * 0.44)
    const heading = wrap(cut(text.heading), width, (s) => measure(s, px, 'heading'))
    const line = wrap(cut(text.line), width, (s) => measure(s, linePx, 'line'))
    const gap = heading.length && line.length ? px * 0.3 : 0
    const total = heading.length * px * 1.08 + gap + line.length * linePx * 1.35
    const narrow =
      heading.every((s) => measure(s, px, 'heading') <= width) &&
      line.every((s) => measure(s, linePx, 'line') <= width)
    return { px, linePx, heading, line, gap, total, ok: narrow && total <= height && width > 0 }
  }

  let set = at(Math.max(least.heading, shape === 'strip' ? h * 0.36 : small * 0.15))
  while (!set.ok && set.px > least.heading) set = at(Math.max(least.heading, set.px * 0.94))

  const middle = shape === 'strip' || (covered && shape === 'wide')
  const start = Math.max(top, middle ? top + (height - set.total) / 2 : bottom - set.total)
  return {
    art,
    artStands,
    logo,
    button,
    heading: { lines: set.heading, size: set.px, x: left, y: start, lineHeight: set.px * 1.08 },
    line: {
      lines: set.line,
      size: set.linePx,
      x: left,
      y: start + set.heading.length * set.px * 1.08 + set.gap,
      lineHeight: set.linePx * 1.35,
    },
    fits:
      set.ok &&
      text.heading.length <= POST_TEXT_MAX &&
      text.line.length <= POST_TEXT_MAX &&
      (shape === 'strip' || !button || button.w <= width),
  }
}
