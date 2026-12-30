import { createHash } from 'node:crypto'
import { MAX_ASSET_BYTES } from '~~/lib/limits'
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
 * ved publish (logo + custom-font-filer). Kuraterede fonte har ingen filer
 * her — de serveres fra vores fælles self-host-lag (delivery-slicen).
 */
export function referencedAssets(tokens: Tokens): Array<{ name: string; contentType: string }> {
  const out: Array<{ name: string; contentType: string }> = []
  const logo = tokens.assets?.logo
  if (logo) {
    out.push({ name: logo.file, contentType: logo.type === 'svg' ? 'image/svg+xml' : 'image/png' })
  }
  const slots = tokens.typography?.slots
  for (const key of ['heading', 'body'] as const) {
    const slot = slots?.[key]
    if (slot?.source === 'custom') {
      for (const name of Object.values(slot.files)) {
        out.push({ name, contentType: 'font/woff2' })
      }
    }
  }
  return out
}

export function fontFileName(family: string, weight: number, slot?: 'heading' | 'body'): string {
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
export const LOGO_FILE = /^logo(?:-[0-9a-f]{16})?\.(?:svg|png)$/
export const FONT_FILE = /^fonts\/[a-z0-9-]+\.woff2$/

/** The type of a file a brand can have; null for any other name. */
export function assetContentType(file: string): string | null {
  if (LOGO_FILE.test(file)) return file.endsWith('.svg') ? 'image/svg+xml' : 'image/png'
  if (FONT_FILE.test(file)) return 'font/woff2'
  return null
}
