import { createHash } from 'node:crypto'
import { MAX_ASSET_BYTES } from '~~/lib/limits'
import {
  ICON_MIN,
  PICTURE_NAME,
  PICTURES,
  pictureOf,
  type Icon,
  type PictureFile,
} from '~~/utils/brand-files'
import { FONT_SLOTS, type FontSlotKey } from '~~/utils/fonts'
import { looksLikeSvg, sanitizeSvg } from './svg-sanitize'
import type { Tokens } from './tokens'

// Upload-validering for brand-assets (forlægget redesign-brand-assets.html):
// 512 KB-caps og format-tjek på MAGIC BYTES, ikke filendelser — endelsen er
// klient-kontrolleret og beviser intet. SVG saniteres FØR lagring, så der
// aldrig ligger et usaniteret dokument i storage (defence-in-depth ift.
// /k-delivery-CSP'en).

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const WOFF2_MAGIC = Buffer.from('wOF2', 'ascii')

export type LogoValidation =
  | { ok: true; type: 'svg'; body: string; contentType: 'image/svg+xml' }
  | { ok: true; type: 'png'; body: Buffer; contentType: 'image/png' }
  | { ok: false; error: 'too_large' | 'unsupported_format' }

export function validateLogoUpload(data: Buffer): LogoValidation {
  if (data.length > MAX_ASSET_BYTES) return { ok: false, error: 'too_large' }
  if (data.subarray(0, 8).equals(PNG_MAGIC)) {
    return { ok: true, type: 'png', body: data, contentType: 'image/png' }
  }
  const text = data.toString('utf8')
  if (looksLikeSvg(text)) {
    return { ok: true, type: 'svg', body: sanitizeSvg(text), contentType: 'image/svg+xml' }
  }
  return { ok: false, error: 'unsupported_format' }
}

interface Size {
  width: number
  height: number
}

function pngSize(png: Buffer): Size | null {
  if (png.length < 24 || png.toString('latin1', 12, 16) !== 'IHDR') return null
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

/** The shape of the drawing, or the size it is given when it has no `viewBox`. */
function svgSize(svg: string): Size | null {
  // Found with `indexOf`, so a file of half-open tags cannot make a pattern slow.
  const start = svg.toLowerCase().indexOf('<svg')
  const tag = svg.slice(start, svg.indexOf('>', start))
  const box = /\sviewBox\s*=\s*["']([^"']*)/i
    .exec(tag)?.[1]
    ?.trim()
    .split(/[\s,]+/)
  const side = (name: string) =>
    new RegExp(`\\s${name}\\s*=\\s*["']([\\d.]+)(?:px)?["']`).exec(tag)?.[1]
  const [width, height] = (box?.length === 4 ? box.slice(2) : [side('width'), side('height')]).map(
    Number,
  )
  return width && height ? { width, height } : null
}

export type IconValidation =
  | Extract<LogoValidation, { ok: true }>
  | { ok: false; error: 'too_large' | 'unsupported_format' }
  | ({ ok: false; error: 'not_square' } & Size)
  | ({ ok: false; error: 'too_small'; min: number } & Size)

export function validateIconUpload(data: Buffer, kind: Icon): IconValidation {
  const picture = validateLogoUpload(data)
  if (!picture.ok) return picture
  const size = picture.type === 'png' ? pngSize(picture.body) : svgSize(picture.body)
  if (!size) return { ok: false, error: 'unsupported_format' }

  // Drawing programs write 23.99 by 24. A PNG has whole pixels.
  const slack = picture.type === 'svg' ? 0.01 * Math.max(size.width, size.height) : 0
  if (Math.abs(size.width - size.height) > slack) return { ok: false, error: 'not_square', ...size }
  const min = ICON_MIN[kind]
  if (picture.type === 'png' && size.width < min) {
    return { ok: false, error: 'too_small', min, ...size }
  }
  return picture
}

export type FontValidation =
  | { ok: true; body: Buffer; contentType: 'font/woff2' }
  | { ok: false; error: 'too_large' | 'unsupported_format' }

export function validateFontUpload(data: Buffer): FontValidation {
  if (data.length > MAX_ASSET_BYTES) return { ok: false, error: 'too_large' }
  if (!data.subarray(0, 4).equals(WOFF2_MAGIC)) return { ok: false, error: 'unsupported_format' }
  return { ok: true, body: data, contentType: 'font/woff2' }
}

/**
 * Font-fil-slug fra familienavn + vægt → `fonts/<slug>-<weight>.woff2`.
 * Skal producere navne der består tokens-schemaets fontFile-mønster
 * (^fonts/[a-z0-9-]+\.woff2$) uanset input — deraf den hårde normalisering
 * og fallback når navnet ikke efterlader noget brugbart.
 */
/**
 * Asset-referencer i tokens der skal promoveres draft → v{n}/ + current/
 * ved publish (billeder + custom-font-filer). Kuraterede fonte har ingen filer
 * her — de serveres fra vores fælles self-host-lag (delivery-slicen).
 */
export function referencedAssets(tokens: Tokens): Array<{ name: string; contentType: string }> {
  const out: Array<{ name: string; contentType: string }> = []
  for (const kind of PICTURES) {
    const picture = tokens.assets?.[kind]
    if (picture) out.push({ name: picture.file, contentType: pictureType(picture) })
  }
  const slots = tokens.typography?.slots
  for (const key of FONT_SLOTS) {
    const slot = slots?.[key]
    if (slot?.source === 'custom') {
      for (const name of Object.values(slot.files)) {
        out.push({ name, contentType: 'font/woff2' })
      }
    }
  }
  return out
}

const pictureType = ({ type }: PictureFile) => (type === 'svg' ? 'image/svg+xml' : 'image/png')

/**
 * The addresses that stay the same when a picture changes, such as `favicon.svg`,
 * and the file each gives. A picture the brand has not got gives the one that is
 * used instead, so an app can always ask for all four.
 */
export function fixedAddresses(
  tokens: Tokens,
): Array<{ address: string; file: string; contentType: string }> {
  return PICTURES.flatMap((kind) => {
    const picture = pictureOf(tokens.assets, kind)
    if (!picture) return []
    const address = `${PICTURE_NAME[kind]}.${picture.type}`
    return [{ address, file: picture.file, contentType: pictureType(picture) }]
  })
}

export function fontFileName(family: string, weight: number, slot?: FontSlotKey): string {
  const slug =
    family
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'font'
  // Slot-præfiks (to-slot-revisionen): samme familie+vægt i begge slots må
  // aldrig kollidere i storage — uploads er per-slot.
  return slot ? `fonts/${slot}-${slug}-${weight}.woff2` : `fonts/${slug}-${weight}.woff2`
}

/**
 * Puts the content's own mark in the name: `logo.svg` → `logo-<hash>.svg`. A new
 * file never replaces the one a published version uses, two versions with
 * different logos differ in their tokens, and a new file has a new address.
 */
export function hashedName(name: string, body: string | Buffer): string {
  const hash = createHash('sha256').update(body).digest('hex').slice(0, 16)
  return name.replace(/\.[a-z0-9]+$/, (extension) => `-${hash}${extension}`)
}

/** False for uploads from before names had a hash: their name can be reused. */
export const hasHash = (name: string): boolean => /-[0-9a-f]{16}\.[a-z0-9]+$/.test(name)

/** Uploads have the hash; themes from before it, and the fixed address, have not. */
const PICTURE_FILE = new RegExp(
  `^(?:${Object.values(PICTURE_NAME).join('|')})(?:-[0-9a-f]{16})?\\.(?:svg|png)$`,
)
export const FONT_FILE = /^fonts\/[a-z0-9-]+\.woff2$/

/** The type of a file a brand can have; null for any other name. */
export function assetContentType(file: string): string | null {
  if (PICTURE_FILE.test(file)) return file.endsWith('.svg') ? 'image/svg+xml' : 'image/png'
  if (FONT_FILE.test(file)) return 'font/woff2'
  return null
}
