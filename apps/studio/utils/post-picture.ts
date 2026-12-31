import { MAX_POST_PICTURE_BYTES } from '~~/lib/limits'

// Pictures for a post. They stay in the browser and are never sent to Studio.

const starts = (bytes: Uint8Array, at: number, text: string) =>
  [...text].every((letter, i) => bytes[at + i] === letter.charCodeAt(0))

/** From the content: the name and the type a browser gives come from the file's ending. */
export async function checkPhoto(file: Blob): Promise<'too_large' | 'format' | null> {
  if (file.size > MAX_POST_PICTURE_BYTES) return 'too_large'
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const known =
    starts(head, 0, '\xff\xd8\xff') ||
    starts(head, 0, '\x89PNG\r\n\x1a\n') ||
    (starts(head, 0, 'RIFF') && starts(head, 8, 'WEBP'))
  return known ? null : 'format'
}

/**
 * An SVG with a size in pixels. Firefox draws none on a canvas without it, and
 * Safari draws a small one large and blurred.
 */
export function sizedSvg(svg: string): string {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  const side = (name: string) => {
    const value = root.getAttribute(name) ?? ''
    return /^[\d.]+(px)?$/.test(value) ? Number.parseFloat(value) : Number.NaN
  }
  const box = root
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  const [w, h] = box?.length === 4 ? [box[2]!, box[3]!] : [side('width'), side('height')]
  if (!(w > 0 && h > 0)) return svg
  if (!box) root.setAttribute('viewBox', `0 0 ${w} ${h}`)
  const k = 1200 / Math.max(w, h)
  root.setAttribute('width', String(w * k))
  root.setAttribute('height', String(h * k))
  return new XMLSerializer().serializeToString(root)
}

/** Reads a picture so it can be drawn. Fails when the browser cannot show it. */
export async function readPicture(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function fetchPicture(url: string): Promise<HTMLImageElement> {
  const answer = await fetch(url)
  if (!answer.ok) throw new Error(`${answer.status}`)
  const blob = await answer.blob()
  if (!blob.type.startsWith('image/svg')) return readPicture(blob)
  return readPicture(new Blob([sizedSvg(await blob.text())], { type: 'image/svg+xml' }))
}
