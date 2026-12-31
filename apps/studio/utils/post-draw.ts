import { inkOn } from '@grundtone-studio/palette'
import { layoutPost, type Area, type PostTemplate, type PostText } from './post-layout'
import type { PostSize } from './post-sizes'
import type { PostGround, PostTheme } from './post-theme'
import { tones } from './tones'

export interface PostPictures {
  logo: HTMLImageElement | null
  /** For a dark background. */
  logoDark: HTMLImageElement | null
  photo: HTMLImageElement | null
}
export interface PostContent extends PostText {
  template: PostTemplate
  ground: PostGround
}

/** Fetches the letters that are used, or the first drawing has the fallback font. */
export async function loadPostFonts({ fonts }: PostTheme, text: PostText): Promise<void> {
  const all = Object.entries(fonts) as [keyof PostText, PostTheme['fonts']['line']][]
  await Promise.allSettled(
    all.map(([part, f]) => document.fonts.load(`${f.weight} 40px ${f.family}`, text[part] || 'a')),
  )
}

/**
 * Draws a post in the size of the file, so what is on the screen is what is
 * downloaded. Answers false when the text cannot be read at this size.
 */
export function drawPost(
  canvas: HTMLCanvasElement,
  size: PostSize,
  theme: PostTheme,
  post: PostContent,
  pictures: PostPictures,
): boolean {
  canvas.width = size.w
  canvas.height = size.h
  const c = canvas.getContext('2d')!
  const ground = theme.grounds[post.ground] ?? theme.grounds.main
  const ink = inkOn(ground)!
  const font = (part: keyof PostTheme['fonts'], px: number) => {
    const { family, weight } = theme.fonts[part]
    c.font = `${weight} ${px}px ${family}`
  }
  const fill = (color: string, { x, y, w, h }: Area) => {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  const round = (color: string, { x, y, w, h }: Area, radius: number) => {
    c.fillStyle = color
    c.beginPath()
    c.roundRect(x, y, w, h, Math.min(radius, h / 2))
    c.fill()
  }
  fill(ground, { x: 0, y: 0, w: size.w, h: size.h })

  const onDark = ink === '#ffffff'
  const logo = (onDark && pictures.logoDark) || pictures.logo
  const at = layoutPost({
    size,
    template: post.template,
    text: post,
    logoRatio: logo ? logo.naturalWidth / logo.naturalHeight : null,
    measure: (text, px, part) => {
      font(part, px)
      return c.measureText(text).width
    },
  })

  if (at.art && post.template === 'picture') {
    const { x, y, w, h } = at.art
    if (pictures.photo) {
      // Fills the area, and keeps the middle.
      const { naturalWidth: pw, naturalHeight: ph } = pictures.photo
      const k = Math.max(w / pw, h / ph)
      const [sw, sh] = [w / k, h / k]
      c.drawImage(pictures.photo, (pw - sw) / 2, (ph - sh) / 2, sw, sh, x, y, w, h)
    } else {
      c.globalAlpha = 0.14
      fill(ink, at.art)
      c.globalAlpha = 1
    }
  } else if (at.art) {
    const { x, y, w, h } = at.art
    const bars = tones(theme.grounds.main).filter((b) => b.color.toLowerCase() !== ground)
    bars.forEach((bar, i) => {
      const from = Math.floor(x + (i * w) / bars.length)
      const to = Math.ceil(x + ((i + 1) * w) / bars.length)
      const long = (h * bar.height) / 100
      fill(bar.color, { x: from, y: at.artStands ? y + h - long : y, w: to - from, h: long })
    })
  }

  if (logo && at.logo) {
    const { x, y, w, h } = at.logo
    // Made for a light page only, so it gets a piece of one.
    if (onDark && !pictures.logoDark) {
      round(theme.grounds.light, at.logo, h * 0.14)
      c.drawImage(logo, x + w * 0.12, y + h * 0.12, w * 0.76, h * 0.76)
    } else {
      c.drawImage(logo, x, y, w, h)
    }
  }

  c.textBaseline = 'alphabetic'
  if (at.button) {
    const { x, y, h, size: px } = at.button
    round(ink, at.button, theme.corner * px)
    font('button', px)
    c.fillStyle = ground
    c.fillText(post.button, x + px * 0.8, y + h / 2 + px * 0.35)
  }
  c.fillStyle = ink
  for (const part of ['heading', 'line'] as const) {
    const { lines, size: px, x, y, lineHeight } = at[part]
    font(part, px)
    lines.forEach((text, i) => c.fillText(text, x, y + i * lineHeight + px * 0.9))
  }
  return at.fits
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))

/**
 * The file for a post: PNG, which keeps letters sharp, or JPG when a photo makes
 * it larger than the service takes.
 */
export async function postFile(
  canvas: HTMLCanvasElement,
  maxBytes: number,
): Promise<{ blob: Blob; type: 'png' | 'jpg' }> {
  const png = await toBlob(canvas, 'image/png')
  if (png && png.size <= maxBytes) return { blob: png, type: 'png' }
  for (const quality of [0.92, 0.85, 0.75, 0.6, 0.45]) {
    const jpg = await toBlob(canvas, 'image/jpeg', quality)
    if (jpg && jpg.size <= maxBytes) return { blob: jpg, type: 'jpg' }
  }
  throw new Error('The picture could not be made small enough')
}
